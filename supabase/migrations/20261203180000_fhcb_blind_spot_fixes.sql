-- Workflow blind spots A1-A6 (3 December 2026). Safe to run more than once. Run in the Supabase SQL Editor.
-- Built from supabase-schema.sql; it does not depend on the correction-scope or round-limit migrations.

begin;

do $$ begin
  if to_regprocedure('public.edge_functions_url()') is null then
    raise exception 'public.edge_functions_url() is missing: create it first (see the top of supabase-schema.sql).';
  end if;
end $$;
alter table public.email_outbox add column if not exists retries integer not null default 0;

-- A1: scopes of a Europe-wide application, and no pass without a scope
create or replace function public.certificate_snapshot(p_application_id uuid)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'organisation', form1->>'company_name',
    'country', form1->>'country',
    'address', concat_ws(', ',
      nullif(form2->>'house_number', ''), nullif(form2->>'street_road', ''), nullif(form2->>'city', ''),
      nullif(form2->>'state_province', ''), nullif(form2->>'postal_code', ''), nullif(form1->>'country', '')),
    -- Form 6 chooses the scopes; the Europe-wide shortcut skips it and chooses them on Form 1 (src/lib/scopes.js)
    'scopes', case
      when jsonb_typeof(form6->'scopeOfActivities') = 'array' and form6->'scopeOfActivities' <> '[]'::jsonb then form6->'scopeOfActivities'
      when form1->>'europeWideRecognition' = 'true' and jsonb_typeof(form1->'europeScopes') = 'array' then form1->'europeScopes'
      else '[]'::jsonb end,
    'otherScope', coalesce(nullif(form6->>'otherScope', ''), form1->>'europeOtherScope')
  )
  from public.fhcb_applications
  where id = p_application_id;
$$;
revoke all on function public.certificate_snapshot(uuid) from public, anon, authenticated;

create or replace function public.require_scope_before_pass()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status and new.status in ('onsite_pending', 'approved')
     and coalesce(public.certificate_snapshot(new.id)->'scopes', '[]'::jsonb) = '[]'::jsonb then
    raise exception 'No scope of recognition is recorded on this application' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.require_scope_before_pass() from public, anon, authenticated;
drop trigger if exists require_scope_before_pass on public.fhcb_applications;
create trigger require_scope_before_pass before update of status on public.fhcb_applications
for each row execute function public.require_scope_before_pass();

-- A3: restore
create or replace function public.restore_backup(p_password text, p_tables jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  password_ok boolean;
  -- parents first, so every row finds the row it points to
  plan text[][] := array[
    ['signatories', 'id'],
    ['signature_defaults', 'doc_type'],
    ['assessors', 'id'],
    ['fhcb_applications', 'id'],
    ['application_events', 'id'],
    ['payments', 'id'],
    ['ai_reviews', 'id'],
    ['application_reports', 'id'],
    ['application_certificates', 'id'],
    ['onsite_appointments', 'id'],
    ['application_note_entries', 'id'],
    ['application_form_reviews', 'application_id, form_no']
  ];
  item text[];
  cols text;
  sets text;
  n bigint;
  top_number bigint;
  counts jsonb := '{}'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'Only administrators can restore a backup' using errcode = '42501';
  end if;
  select (u.encrypted_password = crypt(p_password, u.encrypted_password)) into password_ok
    from auth.users u where u.id = auth.uid();
  if password_ok is not true then
    raise exception 'Wrong password' using errcode = '28P01';
  end if;
  if p_tables is null or jsonb_typeof(p_tables) <> 'object' then
    raise exception 'This is not a backup' using errcode = '22023';
  end if;

  -- the rows are put back exactly as saved: the triggers that write status history, send e-mail or check a status change must not run again
  -- With the triggers on, the restored rows would be rewritten or refused one by one, so nothing is restored at all.
  begin
    perform set_config('session_replication_role', 'replica', true);
  exception when others then
    raise exception 'The backup was not restored: the database triggers could not be switched off (%)', sqlerrm;
  end;

  foreach item slice 1 in array plan loop
    select string_agg(format('%I', column_name), ', ' order by ordinal_position)
      into cols
      from information_schema.columns
     where table_schema = 'public' and table_name = item[1] and is_generated = 'NEVER' and identity_generation is null;
    select string_agg(format('%1$I = excluded.%1$I', column_name), ', ' order by ordinal_position)
      into sets
      from information_schema.columns
     where table_schema = 'public' and table_name = item[1] and is_generated = 'NEVER' and identity_generation is null
       and column_name <> all (string_to_array(replace(item[2], ' ', ''), ','));
    execute format(
      'insert into public.%1$I (%2$s) select %2$s from jsonb_populate_recordset(null::public.%1$I, $1) on conflict (%3$s) do update set %4$s',
      item[1], cols, item[2], sets
    ) using coalesce(p_tables -> item[1], '[]'::jsonb);
    get diagnostics n = row_count;
    counts := counts || jsonb_build_object(item[1], n);
  end loop;

  -- the next certificate must not repeat a number that came back with the backup
  select max(substring(number from '([0-9]+)$')::bigint) into top_number from public.application_certificates;
  if top_number > 0 then
    perform setval('public.certificate_number_seq',
      greatest(top_number, (select case when is_called then last_value else 0 end from public.certificate_number_seq)), true);
  end if;

  -- baselines of open correction rounds are not in the backup, and the triggers that record them were off
  if to_regclass('public.fhcb_correction_baselines') is not null then
    execute 'insert into public.fhcb_correction_baselines(application_id, baseline, opened_at, legacy)
      select a.id, public._fhcb_correction_forms(to_jsonb(a)), now(), true
      from public.fhcb_applications a where a.status = ''needs_correction''
      on conflict (application_id) do nothing';
  end if;
  return counts;
end;
$$;
revoke all on function public.restore_backup(text, jsonb) from public, anon;
grant execute on function public.restore_backup(text, jsonb) to authenticated;

-- A4: clearing data
create or replace function public.clear_data(p_password text, p_categories text[], p_application_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  counts jsonb := '{}'::jsonb;
  password_ok boolean;
  everything boolean := p_application_ids is null;
  ids uuid[] := coalesce(p_application_ids, '{}');
  n bigint;
  category text;
begin
  if not public.is_admin() then
    raise exception 'Only administrators can delete data' using errcode = '42501';
  end if;

  select (u.encrypted_password = crypt(p_password, u.encrypted_password)) into password_ok
    from auth.users u where u.id = auth.uid();
  if password_ok is not true then
    raise exception 'Wrong password' using errcode = '28P01';
  end if;

  if p_categories is null or cardinality(p_categories) = 0 then
    raise exception 'Nothing was selected' using errcode = '22023';
  end if;
  foreach category in array p_categories loop
    if category not in ('applications', 'payments', 'reports', 'appointments', 'certificates', 'notes', 'ai_reviews', 'history', 'form_reviews', 'files') then
      raise exception 'Unknown kind of data: %', category using errcode = '22023';
    end if;
  end loop;

  -- an application that was sent can only move on while its successful payment is on record
  if 'payments' = any(p_categories) and not 'applications' = any(p_categories) and exists (
    select 1 from public.payments p join public.fhcb_applications a on a.id = p.application_id
     where (everything or a.id = any(ids)) and p.status = 'successful' and a.status <> 'draft'
  ) then
    raise exception 'Payments of applications that were already sent cannot be deleted on their own: those applications could never move on. Delete the applications instead.'
      using errcode = '22023';
  end if;

  if 'applications' = any(p_categories) then
    -- an application takes everything attached to it with it (on delete cascade), so those are counted first
    counts := jsonb_build_object(
      'payments',     (select count(*) from public.payments where everything or application_id = any(ids)),
      'reports',      (select count(*) from public.application_reports where everything or application_id = any(ids)),
      'appointments', (select count(*) from public.onsite_appointments where everything or application_id = any(ids)),
      'certificates', (select count(*) from public.application_certificates where everything or application_id = any(ids)),
      'notes',        (select count(*) from public.application_note_entries where everything or application_id = any(ids)),
      'ai_reviews',   (select count(*) from public.ai_reviews where everything or application_id = any(ids)),
      'history',      (select count(*) from public.application_events where everything or application_id = any(ids)),
      'form_reviews', (select count(*) from public.application_form_reviews where everything or application_id = any(ids))
    );
    delete from public.fhcb_applications where everything or id = any(ids);
    get diagnostics n = row_count;
    counts := counts || jsonb_build_object('applications', n);
  else
    if 'payments' = any(p_categories) then
      delete from public.payments where everything or application_id = any(ids);
      get diagnostics n = row_count;
      counts := counts || jsonb_build_object('payments', n);
    end if;
    if 'form_reviews' = any(p_categories) then
      delete from public.application_form_reviews where everything or application_id = any(ids);
      get diagnostics n = row_count;
      counts := counts || jsonb_build_object('form_reviews', n);
    end if;
    -- 'files' deletes nothing here: the uploaded files are removed from storage by the website, after this call has checked the password
    if 'reports' = any(p_categories) then
      -- the sent report of a correction still open is what tells the applicant what to fix
      delete from public.application_reports r where (everything or r.application_id = any(ids))
        and not (r.status = 'sent' and exists (
          select 1 from public.fhcb_applications a where a.id = r.application_id and a.status = 'needs_correction'));
      get diagnostics n = row_count;
      counts := counts || jsonb_build_object('reports', n);
    end if;
    if 'appointments' = any(p_categories) then
      delete from public.onsite_appointments where everything or application_id = any(ids);
      get diagnostics n = row_count;
      counts := counts || jsonb_build_object('appointments', n);
    end if;
    if 'certificates' = any(p_categories) then
      delete from public.application_certificates where everything or application_id = any(ids);
      get diagnostics n = row_count;
      counts := counts || jsonb_build_object('certificates', n);
    end if;
    if 'notes' = any(p_categories) then
      delete from public.application_note_entries where everything or application_id = any(ids);
      get diagnostics n = row_count;
      counts := counts || jsonb_build_object('notes', n);
    end if;
    if 'ai_reviews' = any(p_categories) then
      delete from public.ai_reviews where everything or application_id = any(ids);
      get diagnostics n = row_count;
      counts := counts || jsonb_build_object('ai_reviews', n);
    end if;
    if 'history' = any(p_categories) then
      -- kept: the entry that opened a correction still open, and the submission an application waiting for review is dated by
      delete from public.application_events e where (everything or e.application_id = any(ids))
        and e.id not in (
          select distinct on (k.application_id) k.id
            from public.application_events k
            join public.fhcb_applications a on a.id = k.application_id
           where (a.status = 'needs_correction' and k.to_status = 'needs_correction')
              or (a.status in ('submitted', 'under_review') and k.to_status = 'submitted')
           order by k.application_id, k.created_at desc, k.id desc
        );
      get diagnostics n = row_count;
      counts := counts || jsonb_build_object('history', n);
    end if;
  end if;

  -- certificate numbers are never used again: a deleted certificate may already have been handed out

  insert into public.data_reset_log (admin_id, admin_email, deleted, categories, application_ids)
  values (auth.uid(), auth.jwt() ->> 'email', counts, p_categories, p_application_ids);

  return counts;
end;
$$;
revoke all on function public.clear_data(text, text[], uuid[]) from public, anon;
grant execute on function public.clear_data(text, text[], uuid[]) to authenticated;

-- A5: an application waiting for its visit can be rejected
create or replace function public.status_move_allowed(p_from text, p_to text)
returns boolean
language sql
immutable
as $$
  select (p_from, p_to) in (
    ('submitted',        'under_review'),
    ('submitted',        'approved'),
    ('submitted',        'onsite_pending'),
    ('submitted',        'needs_correction'),
    ('submitted',        'rejected'),
    ('under_review',     'approved'),
    ('under_review',     'onsite_pending'),
    ('under_review',     'needs_correction'),
    ('under_review',     'rejected'),
    ('needs_correction', 'under_review'),
    ('needs_correction', 'rejected'),
    ('onsite_pending',   'approved'),
    ('onsite_pending',   'onsite_failed'),
    -- the applicant gave up or can no longer be assessed: no visit is needed to close the application
    ('onsite_pending',   'rejected'),
    ('onsite_failed',    'onsite_pending'),
    ('onsite_failed',    'rejected'),
    ('approved',         'under_review'),
    ('rejected',         'submitted')
  );
$$;

-- A6: unsent e-mail
create or replace function public.retry_failed_emails()
returns void language plpgsql security definer set search_path = public, extensions, net as $$
declare r record;
begin
  -- Two kinds of mail wait here: one that was tried and failed (attempts > 0, at most 5 rounds), and one that was never tried,
  -- because e-mail was not configured or the first call was lost (attempts = 0, for a week).
  for r in
    select id, attempts from public.email_outbox
     where sent_at is null
       and ((attempts > 0 and retries < 5 and next_attempt_at is not null and next_attempt_at <= now())
         or (attempts = 0 and created_at > now() - interval '7 days' and coalesce(next_attempt_at, created_at) <= now()))
     order by coalesce(next_attempt_at, created_at) limit 20
  loop
    update public.email_outbox
       set attempts = 0, retries = retries + case when r.attempts > 0 then 1 else 0 end, next_attempt_at = now() + interval '4 minutes'
     where id = r.id;
    perform net.http_post(
      url := public.edge_functions_url() || '/send-email',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := jsonb_build_object('record', jsonb_build_object('id', r.id)),
      timeout_milliseconds := 5000
    );
  end loop;
end;
$$;
revoke all on function public.retry_failed_emails() from public, anon, authenticated;

-- The "Send again" button of the administrator: the oldest 20 unsent mails, however old and however often they failed.
create or replace function public.resend_unsent_emails()
returns integer language plpgsql security definer set search_path = public, extensions, net as $$
declare
  r record;
  n integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  for r in
    select id from public.email_outbox
     -- one that was just claimed is being sent right now
     where sent_at is null and (attempts = 0 or next_attempt_at is null or next_attempt_at <= now())
     order by created_at limit 20
  loop
    update public.email_outbox set attempts = 0, retries = 0, next_attempt_at = now() + interval '4 minutes' where id = r.id;
    perform net.http_post(
      url := public.edge_functions_url() || '/send-email',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := jsonb_build_object('record', jsonb_build_object('id', r.id)),
      timeout_milliseconds := 5000
    );
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.resend_unsent_emails() from public, anon;
grant execute on function public.resend_unsent_emails() to authenticated;

notify pgrst, 'reload schema';
commit;
