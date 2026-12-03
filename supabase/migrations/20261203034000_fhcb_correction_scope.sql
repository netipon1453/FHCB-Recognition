-- FHCB correction guard v1. Run on staging before applying to a deployed project.
create table if not exists public.fhcb_correction_baselines (
  application_id uuid primary key references public.fhcb_applications(id) on delete cascade,
  baseline jsonb not null,
  opened_at timestamptz not null,
  legacy boolean not null default false
);
alter table public.fhcb_correction_baselines enable row level security;
revoke all on public.fhcb_correction_baselines from public, anon, authenticated;

create or replace function public._fhcb_correction_forms(p_app jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_object_agg(key, value) from jsonb_each(p_app)
  where key in ('form1','form2','form3','form4','form5','form6');
$$;

create or replace function public._fhcb_correction_capture()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'needs_correction' and old.status is distinct from new.status then
    insert into public.fhcb_correction_baselines(application_id, baseline, opened_at, legacy)
    values (new.id, public._fhcb_correction_forms(to_jsonb(old)), now(), false)
    on conflict (application_id) do update set baseline = excluded.baseline,
      opened_at = excluded.opened_at, legacy = false;
  elsif old.status = 'needs_correction' and new.status is distinct from old.status then
    delete from public.fhcb_correction_baselines where application_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists fhcb_correction_capture on public.fhcb_applications;
create trigger fhcb_correction_capture after update of status on public.fhcb_applications
for each row execute function public._fhcb_correction_capture();

-- A pre-migration round has no reliable before-image. Keep it usable without pretending that earlier edits can be proven.
insert into public.fhcb_correction_baselines(application_id, baseline, opened_at, legacy)
select a.id, public._fhcb_correction_forms(to_jsonb(a)), now(), true
from public.fhcb_applications a where a.status = 'needs_correction'
on conflict (application_id) do nothing;

create or replace function public._fhcb_correction_uploads(p_form jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_form->'uploads') = 'array' then p_form->'uploads' else '[]'::jsonb end;
$$;

create or replace function public._fhcb_correction_scope(p_base jsonb, p_items jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  v_item jsonb; v_field text; v_form text; v_forms jsonb := '[]'; v_docs jsonb := '{}'; v_full boolean := false;
  v_static constant jsonb := '{"application-logo":"form1","registration-certificate":"form2","audit-report":"form3","international-standards":"form3","other-country-recognition":"form3","Attach-Halal-certificate-proof":"form3","abattoir-halal-certificate":"form3","halal-regulation-file":"form4","certification-process":"form4","fhcb-processes":"form4","fhcb-terms-conditions":"form4","sop-approval":"form4","logo-guidelines":"form4","surveillance":"form4","internal-audit-samples":"form4","HalalApplicationFormClient":"form5","officialCertificate":"form5","officialHalalLogo":"form5","statutoryDeclaration":"form5","certificateRegistration":"form5","proofBilling":"form5","otherDocuments":"form5","signature":"form6"}';
begin
  if jsonb_typeof(p_items) is distinct from 'array' then return null; end if;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_field := nullif(v_item->>'field', '');
    v_form := v_item->>'form';
    if v_field is not null then
      select k into v_form
      from jsonb_each(p_base) as f(k, payload)
      where exists (select 1 from jsonb_array_elements(public._fhcb_correction_uploads(payload)) as u(entry)
                    where entry->>'field' = v_field)
      order by k limit 1;
      v_form := coalesce(v_form, v_static->>v_field,
        case when v_field like 'proof-%' then 'form3' when strpos(v_field,'.') > 0 then 'form6' end);
      if v_form is null then return null; end if;
      v_docs := v_docs || jsonb_build_object(v_field, v_form);
    elsif v_form = 'all' then v_full := true;
    elsif v_form in ('form1','form2','form3','form4','form5','form6') then
      if not (v_forms ? v_form) then v_forms := v_forms || jsonb_build_array(v_form); end if;
    else
      return null;
    end if;
  end loop;
  if not v_full and v_forms = '[]'::jsonb and v_docs = '{}'::jsonb then return null; end if;
  if v_full then return '{"full":true,"forms":[],"docs":{}}'::jsonb; end if;
  return jsonb_build_object('full',v_full,'forms',v_forms,'docs',v_docs);
end;
$$;

create or replace function public._fhcb_correction_doc_allowed(p_scope jsonb, p_form text, p_field text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce((p_scope->>'full')::boolean or (p_scope->'forms' ? p_form)
    or ((p_scope->'docs'->>p_field) = p_form), false);
$$;

create or replace function public._fhcb_correction_file_exists(p_path text, p_owner uuid, p_app uuid,
  p_form text, p_field text, p_after timestamptz)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from storage.objects o
    where o.bucket_id = 'documents' and o.name = p_path
      and split_part(o.name,'/',1) = p_owner::text and split_part(o.name,'/',2) = p_app::text
      and split_part(o.name,'/',3) = p_form
      and split_part(o.name,'/',4) = regexp_replace(p_field,'[^A-Za-z0-9_.-]+','_','g')
      and cardinality(string_to_array(o.name,'/')) = 5
      and (p_after is null or o.created_at >= p_after)
  );
$$;

create or replace function public._fhcb_correction_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_round public.fhcb_correction_baselines%rowtype; v_scope jsonb; v_form text;
  v_old jsonb; v_new jsonb; v_old_uploads jsonb; v_new_uploads jsonb;
  v_old_locked jsonb; v_new_locked jsonb; v_entry jsonb;
begin
  if old.status <> 'needs_correction' or auth.uid() is distinct from old.user_id or public.is_admin() then return new; end if;
  if public._fhcb_correction_forms(to_jsonb(new)) is not distinct from public._fhcb_correction_forms(to_jsonb(old)) then return new; end if;

  select * into v_round from public.fhcb_correction_baselines where application_id = old.id;
  if not found then raise exception 'No active correction round' using errcode = '42501'; end if;
  v_scope := public._fhcb_correction_scope(v_round.baseline, public.current_correction_items(old.id));
  if v_scope is null then raise exception 'The correction instructions are unavailable. Contact CICOT before editing.' using errcode = '42501'; end if;

  foreach v_form in array array['form1','form2','form3','form4','form5','form6'] loop
    v_old := coalesce(nullif(to_jsonb(old)->v_form,'null'), '{}'::jsonb);
    v_new := coalesce(nullif(to_jsonb(new)->v_form,'null'), '{}'::jsonb);
    if v_old is not distinct from v_new then continue; end if;
    if jsonb_typeof(v_new) <> 'object' or (v_new ? 'uploads' and jsonb_typeof(v_new->'uploads') is distinct from 'array') then
      raise exception 'Invalid form or document data' using errcode = '22023';
    end if;
    if not ((v_scope->>'full')::boolean or (v_scope->'forms' ? v_form))
      and (v_old - 'uploads') is distinct from (v_new - 'uploads') then
      raise exception 'Answers in % were not returned for correction', v_form using errcode = '42501';
    end if;

    v_old_uploads := public._fhcb_correction_uploads(v_old);
    v_new_uploads := public._fhcb_correction_uploads(v_new);
    select coalesce(jsonb_agg(entry order by pos),'[]') into v_old_locked
      from jsonb_array_elements(v_old_uploads) with ordinality as u(entry,pos)
      where not public._fhcb_correction_doc_allowed(v_scope,v_form,entry->>'field');
    select coalesce(jsonb_agg(entry order by pos),'[]') into v_new_locked
      from jsonb_array_elements(v_new_uploads) with ordinality as u(entry,pos)
      where not public._fhcb_correction_doc_allowed(v_scope,v_form,entry->>'field');
    if v_old_locked is distinct from v_new_locked then
      raise exception 'Only documents returned for correction may be changed' using errcode = '42501';
    end if;
    for v_entry in select value from jsonb_array_elements(v_new_uploads)
      where not exists (select 1 from jsonb_array_elements(v_old_uploads) old_doc(entry) where entry = value) loop
      if nullif(v_entry->>'field','') is null or not public._fhcb_correction_file_exists(
        v_entry->>'path',old.user_id,old.id,v_form,v_entry->>'field',v_round.opened_at
      ) then raise exception 'A newly attached document must exist in this correction round' using errcode = '22023'; end if;
    end loop;
  end loop;
  return new;
end;
$$;

drop trigger if exists zz_fhcb_correction_guard on public.fhcb_applications;
create trigger zz_fhcb_correction_guard before update on public.fhcb_applications
for each row execute function public._fhcb_correction_guard();

-- Keep draft and admin policies. For a correction, new files are scoped and existing objects remain immutable.
create or replace function public._fhcb_correction_storage_allowed(p_name text, p_replace boolean)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_app public.fhcb_applications%rowtype; v_base jsonb; v_scope jsonb;
  v_form text := split_part(p_name,'/',3); v_slot text := split_part(p_name,'/',4);
begin
  if public.is_admin() then return true; end if;
  select * into v_app from public.fhcb_applications
    where id = case when split_part(p_name,'/',2) ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
                    then split_part(p_name,'/',2)::uuid end
      and user_id = auth.uid() and user_id::text = split_part(p_name,'/',1);
  if not found then return false; end if;
  if v_app.status = 'draft' then return true; end if;
  if v_app.status <> 'needs_correction' or p_replace or cardinality(string_to_array(p_name,'/')) <> 5
     or v_form not in ('form1','form2','form3','form4','form5','form6') or v_slot = ''
  then return false; end if;
  select baseline into v_base from public.fhcb_correction_baselines where application_id = v_app.id;
  if not found then return false; end if;
  v_scope := public._fhcb_correction_scope(v_base,public.current_correction_items(v_app.id));
  return coalesce((v_scope->>'full')::boolean or (v_scope->'forms' ? v_form) or exists (
    select 1 from jsonb_each_text(v_scope->'docs') x(field, form)
    where x.form = v_form and regexp_replace(x.field,'[^A-Za-z0-9_.-]+','_','g') = v_slot
  ),false);
end;
$$;

drop policy if exists "fhcb scoped correction uploads" on storage.objects;
create policy "fhcb scoped correction uploads" on storage.objects as restrictive for insert to authenticated
with check (bucket_id <> 'documents' or public._fhcb_correction_storage_allowed(name,false));
drop policy if exists "fhcb correction immutable objects" on storage.objects;
create policy "fhcb correction immutable objects" on storage.objects as restrictive for update to authenticated
using (bucket_id <> 'documents' or public._fhcb_correction_storage_allowed(name,true))
with check (bucket_id <> 'documents' or public._fhcb_correction_storage_allowed(name,true));

create or replace function public.correction_progress(p_application_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_app public.fhcb_applications%rowtype; v_round public.fhcb_correction_baselines%rowtype;
  v_scope jsonb; v_current jsonb; v_field text; v_form text;
  v_forms jsonb := '[]'; v_docs jsonb := '[]'; v_missing text[] := '{}';
begin
  select * into v_app from public.fhcb_applications
    where id = p_application_id and user_id = auth.uid() and status = 'needs_correction';
  if not found then return null; end if;
  select * into v_round from public.fhcb_correction_baselines where application_id = v_app.id;
  if not found then return null; end if;
  v_scope := public._fhcb_correction_scope(v_round.baseline,public.current_correction_items(v_app.id));
  if v_scope is null then return null; end if;
  v_current := public._fhcb_correction_forms(to_jsonb(v_app));
  for v_form in select value from jsonb_array_elements_text(v_scope->'forms') loop
    if v_round.legacy or
      (coalesce(nullif(v_current->v_form,'null'),'{}') - 'uploads') is distinct from
      (coalesce(nullif(v_round.baseline->v_form,'null'),'{}') - 'uploads')
    then v_forms := v_forms || jsonb_build_array(v_form);
    else v_missing := array_append(v_missing,replace(v_form,'form','Form ')); end if;
  end loop;

  for v_field, v_form in select key,value from jsonb_each_text(v_scope->'docs') loop
    if exists (
      select 1 from jsonb_array_elements(public._fhcb_correction_uploads(v_current->v_form)) u(entry)
      where entry->>'field' = v_field
        and (v_round.legacy or not exists (select 1 from jsonb_array_elements(public._fhcb_correction_uploads(v_round.baseline->v_form)) b(previous)
                        where previous->>'path' = entry->>'path'))
        and public._fhcb_correction_file_exists(entry->>'path',v_app.user_id,v_app.id,v_form,v_field,
          case when v_round.legacy then null else v_round.opened_at end)
    )
    then v_docs := v_docs || jsonb_build_array(v_field);
    else v_missing := array_append(v_missing,v_field); end if;
  end loop;

  if (v_scope->>'full')::boolean and not v_round.legacy and v_current is not distinct from v_round.baseline
  then v_missing := array_append(v_missing,'at least one saved change'); end if;
  return jsonb_build_object('forms',v_forms,'documents',v_docs,'missing',to_jsonb(v_missing),'legacy',v_round.legacy);
end;
$$;

create or replace function public.resubmit_application(p_application_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_app public.fhcb_applications%rowtype; v_progress jsonb; v_missing text;
begin
  select * into v_app from public.fhcb_applications
    where id = p_application_id and user_id = auth.uid() for update;
  if not found then raise exception 'Application not found' using errcode = '42501'; end if;
  if v_app.status <> 'needs_correction' then
    raise exception 'Only an application returned for correction can be resubmitted' using errcode = '42501';
  end if;
  if not exists (select 1 from public.payments p where p.application_id = v_app.id and p.status = 'successful') then
    raise exception 'This application has no successful payment' using errcode = '42501';
  end if;
  v_progress := public.correction_progress(v_app.id);
  if v_progress is null then raise exception 'The correction instructions are unavailable. Contact CICOT before resubmitting.' using errcode = '42501'; end if;
  select string_agg(value, ', ') into v_missing from jsonb_array_elements_text(v_progress->'missing');
  if v_missing is not null then raise exception 'Please complete the outstanding corrections: %', v_missing using errcode = '22023'; end if;
  perform set_config('app.resubmit',v_app.id::text,true);
  update public.fhcb_applications set status = 'submitted', updated_at = now() where id = v_app.id;
end;
$$;

revoke all on function public._fhcb_correction_forms(jsonb), public._fhcb_correction_capture(),
  public._fhcb_correction_uploads(jsonb), public._fhcb_correction_scope(jsonb,jsonb),
  public._fhcb_correction_doc_allowed(jsonb,text,text),
  public._fhcb_correction_file_exists(text,uuid,uuid,text,text,timestamptz), public._fhcb_correction_guard(),
  public._fhcb_correction_storage_allowed(text,boolean), public.correction_progress(uuid), public.resubmit_application(uuid)
  from public, anon, authenticated;
grant execute on function public._fhcb_correction_storage_allowed(text,boolean), public.correction_progress(uuid),
  public.resubmit_application(uuid) to authenticated;
notify pgrst, 'reload schema';
