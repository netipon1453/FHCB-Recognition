-- หน้าที่ของไฟล์นี้ สร้างตาราง ฟังก์ชัน และนโยบายสิทธิ์ที่รองรับวงจรใบสมัครตั้งแต่ร่างจนถึงออกใบรับรอง
-- FHCB Recognition System database schema
--
-- Run this file in the Supabase SQL Editor to install or update the system schema.
-- The script expects the Auth and Storage schemas provisioned by Supabase.
-- Existing records are preserved, with backfills for legacy notes and certificates.
--
-- Sections:
--   1. Base schema: applications, payments, admins, storage, AI reviews, history
--   2. Payments: cardholder name
--   3. Review reports
--   4. Application statuses (needs correction, final rejection) and resubmission
--   5. Two ways to pass: complete, or on-site pending, with certificates
--   6. Signatories
--   7. On-site appointments
--   8. On-site appointments: the applicant picks the dates
--   9. Officer notes as a list
--   10. Appointment letter: signature copy on each appointment
--   11. Clear data (Admin > Clear documents)
--   12. Form review (the decision about each application form)
--   13. Assessors (the people sent on on-site visits)
--   14. Uploaded files can only change while the application can be edited
--   15. Workflow: one way at a time
--   16. Form review: the answers that need a fix
--   17. Officer notes: the reason behind a decision
--   18. Email notification outbox
--   19. API access
--
-- Deploy the Edge Functions in supabase/functions separately and set their secrets (see docs/secrets-guide.md).
-- No Database Webhook is needed for email: section 18 calls send-email from a trigger.

begin;

-- ==============================================================================================================
-- >>> BEFORE RUNNING: put your project reference in the line below (Supabase > Project Settings > General). <<<
-- The database calls the send-email function of THIS project. A wrong reference would send another project's calls.
-- ==============================================================================================================
create or replace function public.edge_functions_url()
returns text language sql immutable set search_path = '' as $$
  select 'https://YOUR-PROJECT-REF.supabase.co/functions/v1'
$$;
revoke all on function public.edge_functions_url() from public, anon, authenticated;

do $$
begin
  if public.edge_functions_url() like '%YOUR-PROJECT-REF%' then
    raise exception 'Set your project reference in edge_functions_url() at the top of supabase-schema.sql, then run it again.';
  end if;
end $$;


-- ==============================================================================================================
-- 1. Base schema: applications, payments, admins, storage, AI reviews, history
-- ==============================================================================================================

create table if not exists public.fhcb_applications (
  id               uuid primary key default gen_random_uuid(),
  application_code text not null,
  status           text not null default 'draft',
  current_step     integer not null default 1,
  form1 jsonb, form2 jsonb, form3 jsonb, form4 jsonb, form5 jsonb, form6 jsonb,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
alter table public.fhcb_applications enable row level security;


create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.admins enable row level security;

create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;


drop policy if exists "admins read self" on public.admins;
create policy "admins read self" on public.admins
  for select to authenticated using (user_id = auth.uid());


alter table public.fhcb_applications
  add column if not exists user_id uuid references auth.users(id) default auth.uid(),
  add column if not exists review_note text,
  add column if not exists reviewed_by uuid references auth.users(id),
  add column if not exists reviewed_at timestamptz;

create index if not exists fhcb_applications_user_id_idx on public.fhcb_applications(user_id);


drop policy if exists "test anon insert" on public.fhcb_applications;
drop policy if exists "test anon select" on public.fhcb_applications;
drop policy if exists "test anon update" on public.fhcb_applications;

drop policy if exists "owner insert" on public.fhcb_applications;
create policy "owner insert" on public.fhcb_applications
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'draft');

drop policy if exists "owner select" on public.fhcb_applications;
create policy "owner select" on public.fhcb_applications
  for select to authenticated using (user_id = auth.uid());


drop policy if exists "admin select" on public.fhcb_applications;
create policy "admin select" on public.fhcb_applications
  for select to authenticated using (public.is_admin());

drop policy if exists "admin update" on public.fhcb_applications;
create policy "admin update" on public.fhcb_applications
  for update to authenticated using (public.is_admin()) with check (public.is_admin());


do $$
begin
  if to_regclass('public.application_notes') is null then
    create table public.application_notes (
      application_id uuid primary key references public.fhcb_applications(id) on delete cascade,
      note           text not null default '',
      updated_by     uuid default auth.uid(),
      updated_at     timestamptz not null default now()
    );
    insert into public.application_notes (application_id, note)
      select id, review_note from public.fhcb_applications
      where nullif(trim(review_note), '') is not null;
    update public.fhcb_applications set review_note = null
      where id in (select application_id from public.application_notes);
  end if;
end $$;
alter table public.application_notes enable row level security;

drop policy if exists "admin reads notes" on public.application_notes;
create policy "admin reads notes" on public.application_notes
  for select to authenticated using (public.is_admin());

drop policy if exists "admin writes notes" on public.application_notes;
create policy "admin writes notes" on public.application_notes
  for insert to authenticated with check (public.is_admin());

drop policy if exists "admin edits notes" on public.application_notes;
create policy "admin edits notes" on public.application_notes
  for update to authenticated using (public.is_admin()) with check (public.is_admin());


create table if not exists public.payments (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.fhcb_applications(id) on delete cascade,
  charge_id      text unique,
  cardholder_name text,
  amount_satang  integer not null,
  currency       text not null default 'thb',
  method         text not null default 'card',   
  status         text not null default 'pending', 
  slip_path      text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
alter table public.payments enable row level security;


create unique index if not exists payments_one_live_per_application
  on public.payments (application_id) where status in ('pending', 'successful');

drop policy if exists "owner reads payments" on public.payments;
create policy "owner reads payments" on public.payments
  for select to authenticated
  using (exists (select 1 from public.fhcb_applications a
                 where a.id = application_id and a.user_id = auth.uid()));


drop policy if exists "owner records transfer" on public.payments;

drop policy if exists "admin updates payments" on public.payments;
create policy "admin updates payments" on public.payments
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin reads payments" on public.payments;
create policy "admin reads payments" on public.payments
  for select to authenticated using (public.is_admin());


insert into storage.buckets (id, name, public)
values ('documents', 'documents', false)
on conflict (id) do nothing;


update storage.buckets
set file_size_limit = 10485760,  
    allowed_mime_types = array['application/pdf', 'image/png', 'image/jpeg', 'image/webp']
where id = 'documents';


drop policy if exists "owner reads files" on storage.objects;
create policy "owner reads files" on storage.objects
  for select to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "admin reads files" on storage.objects;
create policy "admin reads files" on storage.objects
  for select to authenticated
  using (bucket_id = 'documents' and public.is_admin());


create table if not exists public.application_events (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.fhcb_applications(id) on delete cascade,
  actor_id       uuid,
  actor_email    text,
  from_status    text,
  to_status      text not null,
  note           text,
  created_at     timestamptz not null default now()
);
create index if not exists application_events_application_idx on public.application_events(application_id, created_at);
alter table public.application_events enable row level security;

drop policy if exists "admin reads events" on public.application_events;
create policy "admin reads events" on public.application_events
  for select to authenticated using (public.is_admin());

create or replace function public.log_status_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status then
    insert into public.application_events (application_id, actor_id, actor_email, from_status, to_status, note)
    values (
      new.id,
      auth.uid(),
      (select email from auth.users where id = auth.uid()),
      old.status,
      new.status,
      case
        when new.review_note is distinct from old.review_note then nullif(trim(coalesce(new.review_note, '')), '')
      end
    );
  end if;
  return new;
end;
$$;

drop trigger if exists log_status_change on public.fhcb_applications;
create trigger log_status_change
  after update on public.fhcb_applications
  for each row execute function public.log_status_change();

create table if not exists public.ai_reviews (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.fhcb_applications(id) on delete cascade,
  status         text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  requested_by   uuid default auth.uid(),
  model          text,
  result         jsonb,
  error          text,
  created_at     timestamptz not null default now(),
  started_at     timestamptz,
  finished_at    timestamptz,
  lease_until    timestamptz
);
alter table public.ai_reviews add column if not exists lease_until timestamptz;
alter table public.ai_reviews add column if not exists paused_at timestamptz;
create index if not exists ai_reviews_application_idx on public.ai_reviews(application_id, created_at desc);
create unique index if not exists ai_reviews_one_active_per_application
  on public.ai_reviews (application_id) where status in ('queued', 'running');
alter table public.ai_reviews enable row level security;

drop policy if exists "admin reads ai reviews" on public.ai_reviews;
create policy "admin reads ai reviews" on public.ai_reviews
  for select to authenticated using (public.is_admin());

drop policy if exists "admin requests ai reviews" on public.ai_reviews;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'payments') then
    alter publication supabase_realtime add table public.payments;
  end if;
end $$;

notify pgrst, 'reload schema';


-- ==============================================================================================================
-- 2. Payments: cardholder name
-- ==============================================================================================================

alter table public.payments add column if not exists cardholder_name text;


-- ==============================================================================================================
-- 3. Review reports
-- ==============================================================================================================

-- Review reports: an administrator writes a summary of what is missing or wrong in an application
-- (optionally started from the AI check), edits it, and sends it to the applicant.
-- Sending publishes the report and queues the notification defined in section 18.

create table if not exists public.application_reports (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.fhcb_applications(id) on delete cascade,
  created_by     uuid default auth.uid(),
  source         text not null default 'manual' check (source in ('manual', 'ai')),
  title          text not null default 'Document review report',
  summary        text not null default '',
  items          jsonb not null default '[]'::jsonb,
  verification   jsonb not null default '{}'::jsonb,
  status         text not null default 'draft' check (status in ('draft', 'sent')),
  sent_at        timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- Existing projects may have reports created before detailed verification was added.
alter table public.application_reports add column if not exists verification jsonb not null default '{}'::jsonb;
alter table public.application_reports add column if not exists correction_event_id uuid references public.application_events(id) on delete set null;
create unique index if not exists application_reports_correction_event_idx
  on public.application_reports(correction_event_id) where correction_event_id is not null;

create index if not exists application_reports_application_idx
  on public.application_reports (application_id, created_at desc);

create unique index if not exists application_reports_ai_form_idx
  on public.application_reports (application_id, (verification->>'aiReviewId'), (verification->>'aiFormNumber'))
  where source = 'ai' and verification ? 'aiFormNumber';

alter table public.application_reports enable row level security;

-- administrators read and create reports, and change or delete them only while they are drafts
drop policy if exists "admin reads reports" on public.application_reports;
create policy "admin reads reports" on public.application_reports
  for select to authenticated using (public.is_admin());

drop policy if exists "admin creates reports" on public.application_reports;
create policy "admin creates reports" on public.application_reports
  for insert to authenticated with check (public.is_admin() and status = 'draft');

drop policy if exists "admin edits draft reports" on public.application_reports;
create policy "admin edits draft reports" on public.application_reports
  for update to authenticated using (public.is_admin() and status = 'draft') with check (public.is_admin());

drop policy if exists "admin deletes draft reports" on public.application_reports;
create policy "admin deletes draft reports" on public.application_reports
  for delete to authenticated using (public.is_admin() and status = 'draft');

-- applicants only see reports that were sent for their own applications
drop policy if exists "owner reads sent reports" on public.application_reports;
create policy "owner reads sent reports" on public.application_reports
  for select to authenticated
  using (status = 'sent'
         and exists (select 1 from public.fhcb_applications a
                     where a.id = application_id and a.user_id = auth.uid()));


-- ==============================================================================================================
-- 4. Application statuses (needs correction, final rejection) and resubmission
-- ==============================================================================================================

-- Application statuses include document review, correction, on-site assessment, and the final decision.
--   needs_correction  the reviewer returned the application; the applicant may edit it and resubmit without paying again.
--   rejected          final: the applicant can no longer edit or resubmit.

-- Upgrade the legacy status constraint to the full workflow.
do $$
declare
  existing text;
begin
  select conname into existing
  from pg_constraint
  where conrelid = 'public.fhcb_applications'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) like '%under_review%';
  if existing is not null then
    execute format('alter table public.fhcb_applications drop constraint %I', existing);
  end if;
end $$;

alter table public.fhcb_applications
  add constraint fhcb_applications_status_check
  check (status in ('draft', 'submitted', 'under_review', 'needs_correction',
                    'onsite_pending', 'onsite_failed', 'approved', 'rejected'));

-- Applicants may edit drafts and applications returned for correction.
drop policy if exists "owner update" on public.fhcb_applications;
create policy "owner update" on public.fhcb_applications
  for update to authenticated
  using (user_id = auth.uid() and status in ('draft', 'needs_correction'))
  with check (user_id = auth.uid() and status in ('draft', 'needs_correction'));


-- Resubmit after a correction request.
create or replace function public.resubmit_application(p_application_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  app public.fhcb_applications;
begin
  select * into app from public.fhcb_applications
    where id = p_application_id and user_id = auth.uid()
    for update;
  if not found then
    raise exception 'Application not found' using errcode = '42501';
  end if;
  if app.status <> 'needs_correction' then
    raise exception 'Only an application returned for correction can be resubmitted' using errcode = '42501';
  end if;
  if not exists (select 1 from public.payments p where p.application_id = app.id and p.status = 'successful') then
    raise exception 'This application has no successful payment' using errcode = '42501';
  end if;

  perform set_config('app.resubmit', app.id::text, true);
  update public.fhcb_applications set status = 'submitted', updated_at = now() where id = app.id;
end;
$$;

revoke all on function public.resubmit_application(uuid) from public, anon;
grant execute on function public.resubmit_application(uuid) to authenticated;


-- ==============================================================================================================
-- 5. Two ways to pass: complete, or on-site pending, with certificates
-- ==============================================================================================================

-- Two ways to pass, and the certificates that go with them.
--
--   approved        complete: the documents passed and no on-site assessment is needed, or the on-site assessment passed.
--                   A full certificate is issued.
--   onsite_pending  the documents passed but an on-site assessment is still to be done.
--                   A provisional certificate marked "On-site assessment pending" is issued.
--   onsite_failed   the on-site assessment failed: the on-site assessment must be done again.
--                   The reviewer schedules a new assessment (back to onsite_pending); when it passes the status becomes approved.
--

create sequence if not exists public.certificate_number_seq start 1;
grant usage on sequence public.certificate_number_seq to authenticated;

create table if not exists public.application_certificates (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.fhcb_applications(id) on delete cascade,
  kind           text not null check (kind in ('provisional', 'full')),
  number         text not null unique
                 default ('CICOT-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.certificate_number_seq')::text, 4, '0')),
  remark         text,
  issued_at      timestamptz not null default now(),
  issued_by      uuid default auth.uid(),
  unique (application_id, kind)
);

alter table public.application_certificates enable row level security;

drop policy if exists "admin reads certificates" on public.application_certificates;
create policy "admin reads certificates" on public.application_certificates
  for select to authenticated using (public.is_admin());

drop policy if exists "owner reads certificates" on public.application_certificates;
create policy "owner reads certificates" on public.application_certificates
  for select to authenticated
  using (exists (select 1 from public.fhcb_applications a
                 where a.id = application_id and a.user_id = auth.uid()));


-- applications that were already approved get their full certificate
insert into public.application_certificates (application_id, kind)
select id, 'full' from public.fhcb_applications where status = 'approved'
on conflict (application_id, kind) do nothing;


-- ==============================================================================================================
-- 6. Signatories
-- ==============================================================================================================

-- Signatories for review reports, appointment letters, certificates and receipts.
--
-- The people who sign are kept in one shared list (name, title and signature image), managed by administrators.
-- For each kind of document one signatory is the default, so the same person signs every certificate, whichever
-- administrator changes the status. When a document is issued the signature is copied into that document, so a
-- document always shows the signature it was issued with, even if the signatory is changed later.
-- Applicants only ever see the copy inside their own document, never this list.
--   certificate  recognition certificates (provisional and full)
--   report       review reports and correction reports
--   appointment  on-site appointment letters
--   receipt      payment receipts (issued automatically, so the receipt reads the default when it is opened)
--

create table if not exists public.signatories (
  id            uuid primary key default gen_random_uuid(),
  prefix        text not null default '',
  prefix_beside boolean not null default false,
  name          text not null check (length(trim(name)) > 0),
  title         text not null default '',
  image      text not null check (image like 'data:image/%' and length(image) < 400000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.signature_defaults (
  doc_type     text primary key check (doc_type in ('certificate', 'report', 'appointment', 'receipt')),
  signatory_id uuid references public.signatories(id) on delete set null,
  updated_at   timestamptz not null default now()
);

-- upgrade for a database that created the table before the prefix existed
alter table public.signatories add column if not exists prefix text not null default '';
alter table public.signatories add column if not exists prefix_beside boolean not null default false;

-- a prefix (Dr., Mr., a rank such as Pol.Maj.Gen.) is kept apart from the name; "beside" prints it next to the signature
-- instead of in front of the name. Names saved with a prefix typed in front are split once.
update public.signatories
   set prefix = substring(name from '^(?:Dr|Mr|Mrs|Ms|Prof)\.'),
       name   = regexp_replace(name, '^(?:Dr|Mr|Mrs|Ms|Prof)\.\s+', '')
 where prefix = '' and name ~ '^(?:Dr|Mr|Mrs|Ms|Prof)\.\s+';

alter table public.signatories enable row level security;
alter table public.signature_defaults enable row level security;

drop policy if exists "admin manages signatories" on public.signatories;
create policy "admin manages signatories" on public.signatories
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin manages signature defaults" on public.signature_defaults;
create policy "admin manages signature defaults" on public.signature_defaults
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Upgrade from the earlier per-administrator signatures (admin_signatures): the newest "general" signature becomes
-- the default for reports, appointment letters and receipts, and the newest "certificate" one for certificates.
-- Runs only while the list is still empty.
do $$
begin
  if to_regclass('public.admin_signatures') is not null and not exists (select 1 from public.signatories) then
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'admin_signatures' and column_name = 'kind'
    ) then
      -- two signatures per administrator (general and certificate)
      with src as (
        select distinct on (kind) kind, signer_name, signer_title, image
        from public.admin_signatures
        where trim(signer_name) <> ''
        order by kind, updated_at desc
      ),
      ins as (
        insert into public.signatories (name, title, image)
        select signer_name, signer_title, image from src
        returning id, name, title, image
      )
      insert into public.signature_defaults (doc_type, signatory_id)
      select t.doc_type, ins.id
      from src
      join ins on ins.image = src.image and ins.name = src.signer_name
      cross join lateral unnest(
        case when src.kind = 'certificate' then array['certificate'] else array['report', 'appointment', 'receipt'] end
      ) as t(doc_type)
      on conflict (doc_type) do nothing;
    else
      -- one signature per administrator: the newest one signs everything
      with src as (
        select signer_name, signer_title, image
        from public.admin_signatures
        where trim(signer_name) <> ''
        order by updated_at desc
        limit 1
      ),
      ins as (
        insert into public.signatories (name, title, image)
        select signer_name, signer_title, image from src
        returning id
      )
      insert into public.signature_defaults (doc_type, signatory_id)
      select t.doc_type, ins.id
      from ins
      cross join unnest(array['certificate', 'report', 'appointment', 'receipt']) as t(doc_type)
      on conflict (doc_type) do nothing;
    end if;
  end if;
end;
$$;

-- the copy that travels with each document
alter table public.application_reports add column if not exists signature jsonb;
alter table public.application_certificates add column if not exists signature jsonb;

-- A certificate keeps what it was issued with: its expiry date (full certificates last three years) and a copy of the
-- organisation details printed on it, so changing the application form later does not change a certificate already issued.
alter table public.application_certificates add column if not exists expires_at timestamptz;
alter table public.application_certificates add column if not exists snapshot jsonb;
-- who re-issued the certificate and when (the first, automatic issue is not listed)
alter table public.application_certificates add column if not exists reissued jsonb not null default '[]'::jsonb;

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

-- certificates issued before these columns existed
update public.application_certificates set snapshot = public.certificate_snapshot(application_id) where snapshot is null;
update public.application_certificates set expires_at = issued_at + interval '3 years' where kind = 'full' and expires_at is null;


-- The receipt is issued automatically when the applicant pays, so it reads the default receipt signatory when it is opened.
-- Any signed-in user may call this; it returns only the picture, name and title that are printed on the receipt anyway.
create or replace function public.receipt_signature()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('image', s.image, 'prefix', s.prefix, 'beside', s.prefix_beside, 'name', s.name, 'title', s.title)
  from public.signature_defaults d
  join public.signatories s on s.id = d.signatory_id
  where d.doc_type = 'receipt';
$$;

revoke all on function public.receipt_signature() from public, anon;
grant execute on function public.receipt_signature() to authenticated;

-- Re-issue a certificate by hand, for when the automatic one went wrong (no certificate, a blank or wrong signature).
-- Only an administrator can call it. If the application already has a certificate of that kind it keeps its number and gets
-- today's date and the current certificate signatory; if it has none, one is issued. The application must be in the stage
-- the kind belongs to: provisional while the on-site assessment is pending, full once approved.
create or replace function public.reissue_certificate(p_application_id uuid, p_kind text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  app_status text;
  signer jsonb;
begin
  if not public.is_admin() then
    return 'not_allowed';
  end if;
  if p_kind not in ('provisional', 'full') then
    return 'bad_kind';
  end if;

  select status into app_status from public.fhcb_applications where id = p_application_id;
  if app_status is null then
    return 'not_found';
  end if;
  if (p_kind = 'provisional' and app_status <> 'onsite_pending') or (p_kind = 'full' and app_status <> 'approved') then
    return 'wrong_status';
  end if;

  select jsonb_build_object('image', s.image, 'prefix', s.prefix, 'beside', s.prefix_beside, 'name', s.name, 'title', s.title)
    into signer
    from public.signature_defaults d
    join public.signatories s on s.id = d.signatory_id
    where d.doc_type = 'certificate';

  if exists (select 1 from public.application_certificates where application_id = p_application_id and kind = p_kind) then
    update public.application_certificates
       set signature = signer,
           snapshot = public.certificate_snapshot(p_application_id),
           issued_at = now(),
           expires_at = case when p_kind = 'full' then now() + interval '3 years' else null end,
           reissued = reissued || jsonb_build_array(jsonb_build_object('at', now(), 'by', (select email from auth.users where id = auth.uid())))
     where application_id = p_application_id and kind = p_kind;
  elsif p_kind = 'provisional' then
    insert into public.application_certificates (application_id, kind, remark, signature, snapshot)
    values (p_application_id, 'provisional', 'On-site assessment pending', signer, public.certificate_snapshot(p_application_id));
  else
    insert into public.application_certificates (application_id, kind, signature, snapshot, expires_at)
    values (p_application_id, 'full', signer, public.certificate_snapshot(p_application_id), now() + interval '3 years');
  end if;
  return 'ok';
end;
$$;

revoke all on function public.reissue_certificate(uuid, text) from public, anon;
grant execute on function public.reissue_certificate(uuid, text) to authenticated;


-- ==============================================================================================================
-- 7. On-site appointments
-- ==============================================================================================================

-- On-site assessment appointments.
--
-- When an application is "Documents passed, on-site pending" (or "On-site failed"), an administrator offers the
-- applicant up to three dates, or fixes one date. The applicant confirms one of the offered dates or asks for
-- other dates, and the administrator offers new ones. Each attempt is one "round", so a failed assessment that
-- has to be done again simply gets a new appointment.
--
--   proposed          dates offered, waiting for the applicant
--   change_requested  the applicant asked for other dates (with a note)
--   confirmed         a date is agreed
--   completed         closed when the on-site result is recorded (pass or fail), by the status change itself
--   cancelled         closed because the administrator withdrew it or the application left the on-site stage
--

create table if not exists public.onsite_appointments (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid not null references public.fhcb_applications(id) on delete cascade,
  round           integer not null default 1,
  status          text not null default 'proposed',
  options         jsonb not null default '[]'::jsonb,
  scheduled_at    timestamptz,
  duration_hours  numeric not null default 4 check (duration_hours > 0 and duration_hours <= 24),
  location        text not null default '',
  admin_note      text not null default '',
  applicant_note  text not null default '',
  result          text check (result in ('pass', 'fail')),
  result_note     text,
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  responded_at    timestamptz,
  completed_at    timestamptz
);

create index if not exists onsite_appointments_application_idx
  on public.onsite_appointments (application_id, round);

alter table public.onsite_appointments enable row level security;

drop policy if exists "admin reads appointments" on public.onsite_appointments;
create policy "admin reads appointments" on public.onsite_appointments
  for select to authenticated using (public.is_admin());

drop policy if exists "admin creates appointments" on public.onsite_appointments;
create policy "admin creates appointments" on public.onsite_appointments
  for insert to authenticated with check (public.is_admin() and status in ('proposed', 'confirmed'));

drop policy if exists "admin changes appointments" on public.onsite_appointments;
create policy "admin changes appointments" on public.onsite_appointments
  for update to authenticated using (public.is_admin()) with check (public.is_admin());


alter table public.onsite_appointments alter column round set default 0;

-- each round number is used once per application (a cancelled round can be used again)
create unique index if not exists onsite_one_appointment_per_round
  on public.onsite_appointments (application_id, round) where status <> 'cancelled';

-- numbering of rounds, and appointments only exist at the on-site stage
create or replace function public.prepare_onsite_appointment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from public.fhcb_applications a
                 where a.id = new.application_id and a.status in ('onsite_pending', 'onsite_failed')) then
    raise exception 'An on-site appointment needs an application that is waiting for its on-site assessment'
      using errcode = '42501';
  end if;
  -- an application has rounds 1 to 3; round 0 (the default) means "the first free one"
  if coalesce(new.round, 0) < 1 then
    select n into new.round from generate_series(1, 3) as n
      where not exists (select 1 from public.onsite_appointments
                        where application_id = new.application_id and round = n and status <> 'cancelled')
      order by n limit 1;
    if new.round is null then
      raise exception 'All 3 on-site assessment rounds have been used' using errcode = '23514';
    end if;
  elsif new.round > 3 then
    raise exception 'All 3 on-site assessment rounds have been used' using errcode = '23514';
  elsif exists (select 1 from public.onsite_appointments
                where application_id = new.application_id and round = new.round and status <> 'cancelled') then
    raise exception 'That round already has an appointment' using errcode = '23505';
  end if;
  return new;
end;
$$;

drop trigger if exists prepare_onsite_appointment on public.onsite_appointments;
create trigger prepare_onsite_appointment
  before insert on public.onsite_appointments
  for each row execute function public.prepare_onsite_appointment();

-- the applicant's answer: pick one of the offered dates, or ask for other dates with a note
create or replace function public.respond_onsite_appointment(p_appointment_id uuid, p_choice timestamptz, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  appointment public.onsite_appointments;
begin
  select o.* into appointment
    from public.onsite_appointments o
    join public.fhcb_applications a on a.id = o.application_id
    where o.id = p_appointment_id and a.user_id = auth.uid()
    for update of o;
  if not found then
    raise exception 'Appointment not found' using errcode = '42501';
  end if;
  if appointment.status not in ('proposed', 'change_requested') then
    raise exception 'This appointment can no longer be answered' using errcode = '42501';
  end if;

  if p_choice is not null then
    if not exists (select 1 from jsonb_array_elements_text(appointment.options) as offered(value)
                   where offered.value::timestamptz = p_choice) then
      raise exception 'That date was not offered' using errcode = '42501';
    end if;
    update public.onsite_appointments
      set status = 'confirmed', scheduled_at = p_choice, responded_at = now(), updated_at = now(),
          scheduled_end_date = nullif(
            appointment.option_ends ->> (select offered.value from jsonb_array_elements_text(appointment.options) as offered(value)
                                          where offered.value::timestamptz = p_choice limit 1), '')::date,
          applicant_note = coalesce(nullif(trim(p_note), ''), applicant_note)
      where id = appointment.id;
  else
    if nullif(trim(coalesce(p_note, '')), '') is null then
      raise exception 'Please say which dates would suit you' using errcode = '22023';
    end if;
    update public.onsite_appointments
      set status = 'change_requested', applicant_note = trim(p_note), responded_at = now(), updated_at = now()
      where id = appointment.id;
  end if;
end;
$$;

revoke all on function public.respond_onsite_appointment(uuid, timestamptz, text) from public, anon;
grant execute on function public.respond_onsite_appointment(uuid, timestamptz, text) to authenticated;

-- closing appointments follows the application status:
--   on-site passed or failed  -> the open appointment is completed with that result
--   any other move away from the on-site stage -> the open appointment is cancelled


-- ==============================================================================================================
-- 8. On-site appointments: the applicant picks the dates
-- ==============================================================================================================

-- On-site appointments, version 2: the applicant picks the dates.
--
-- After "Documents passed, on-site pending" the applicant chooses up to three half-day slots (morning 09:00 or
-- afternoon 13:00, Bangkok time) on working days, at least 7 days ahead and at most 90 days ahead. An administrator
-- confirms one of them, or asks the applicant to choose again with a reason. Administrators can still offer or fix
-- dates themselves (an earlier section of this file); both ways end in the same "confirmed" appointment.
--
--   requested       the applicant picked dates, waiting for an administrator to confirm one
--   repick_needed   the administrator asked the applicant to choose again (with a note)
--

alter table public.onsite_appointments drop constraint if exists onsite_appointments_status_check;
alter table public.onsite_appointments
  add constraint onsite_appointments_status_check
  check (status in ('proposed', 'change_requested', 'requested', 'repick_needed', 'confirmed', 'completed', 'cancelled'));

drop index if exists public.onsite_one_open_per_application;
create unique index onsite_one_open_per_application
  on public.onsite_appointments (application_id)
  where status in ('proposed', 'change_requested', 'requested', 'repick_needed', 'confirmed');

-- An assessment can take several days: each option offered by an administrator may carry a last day.
--   option_ends         start of an offered option -> last day of that option ("2026-12-04"); absent for one-day options
--   scheduled_end_date  last day of the confirmed assessment (null for a one-day assessment)
alter table public.onsite_appointments add column if not exists option_ends jsonb not null default '{}'::jsonb;
alter table public.onsite_appointments add column if not exists scheduled_end_date date;

-- the assessment criteria and reference documents an administrator ticked for the appointment (printed in the letter):
-- tas = Thai agriculture standard: Halal Food (TACFS 8400-2025), oic = OIC/SMIIC 2: 2019, docs = the HCB's own documents
alter table public.onsite_appointments add column if not exists criteria jsonb not null default '["tas", "oic", "docs"]'::jsonb;

-- the type of assessment an administrator ticked (printed in the letter): pre, accreditation, periodic, re, special, extension, unannounced
alter table public.onsite_appointments add column if not exists assessment_types jsonb not null default '["accreditation"]'::jsonb;

-- the names of the assessors, one per line (printed in the letter)
alter table public.onsite_appointments add column if not exists assessor_names text not null default '';

-- An appointment fixed by an administrator is a draft until it is sent (sent_at is null): the applicant does not see it before that.
-- Appointments the applicant makes themselves are sent from the start. The default covers them; existing appointments count as sent.
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'onsite_appointments' and column_name = 'sent_at') then
    alter table public.onsite_appointments add column sent_at timestamptz default now();
    update public.onsite_appointments set sent_at = coalesce(responded_at, created_at);
  end if;
end;
$$;

drop policy if exists "owner reads appointments" on public.onsite_appointments;
create policy "owner reads appointments" on public.onsite_appointments
  for select to authenticated
  using (sent_at is not null
         and exists (select 1 from public.fhcb_applications a where a.id = application_id and a.user_id = auth.uid()));

-- the applicant's choice of dates; creates the appointment, or replaces the dates after "choose again"
create or replace function public.request_onsite_dates(p_application_id uuid, p_dates timestamptz[], p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  slot timestamptz;
  local_slot timestamp;
  dates timestamptz[];
  existing public.onsite_appointments;
begin
  if not exists (select 1 from public.fhcb_applications a
                 where a.id = p_application_id and a.user_id = auth.uid()
                   and a.status in ('onsite_pending', 'onsite_failed')) then
    raise exception 'This application is not waiting for an on-site assessment' using errcode = '42501';
  end if;

  select array_agg(distinct d order by d) into dates from unnest(p_dates) as d;
  if dates is null or cardinality(dates) not between 1 and 3 then
    raise exception 'Choose between one and three dates' using errcode = '22023';
  end if;

  foreach slot in array dates loop
    local_slot := slot at time zone 'Asia/Bangkok';
    if extract(isodow from local_slot) > 5 then
      raise exception 'On-site assessments are on working days (Monday to Friday)' using errcode = '22023';
    end if;
    if local_slot::time not in (time '09:00', time '13:00') then
      raise exception 'Choose the morning (09:00) or the afternoon (13:00)' using errcode = '22023';
    end if;
    if slot < now() + interval '7 days' then
      raise exception 'Choose a date at least 7 days from today' using errcode = '22023';
    end if;
    if slot > now() + interval '90 days' then
      raise exception 'Choose a date within the next 90 days' using errcode = '22023';
    end if;
  end loop;

  select o.* into existing from public.onsite_appointments o
    where o.application_id = p_application_id
      and o.status in ('proposed', 'change_requested', 'requested', 'repick_needed', 'confirmed')
    for update;

  if found then
    if existing.status not in ('requested', 'repick_needed') then
      raise exception 'There is already an appointment for this application' using errcode = '42501';
    end if;
    update public.onsite_appointments
      set status = 'requested', options = to_jsonb(dates), applicant_note = coalesce(trim(p_note), ''),
          responded_at = now(), updated_at = now()
      where id = existing.id;
  else
    insert into public.onsite_appointments (application_id, status, options, applicant_note, responded_at)
      values (p_application_id, 'requested', to_jsonb(dates), coalesce(trim(p_note), ''), now());
  end if;
end;
$$;

revoke all on function public.request_onsite_dates(uuid, timestamptz[], text) from public, anon;
grant execute on function public.request_onsite_dates(uuid, timestamptz[], text) to authenticated;

-- Closing appointments follows the application status.
create or replace function public.close_onsite_appointments()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status and old.status in ('onsite_pending', 'onsite_failed') then
    if old.status = 'onsite_pending' and new.status in ('approved', 'onsite_failed') then
      update public.onsite_appointments
        set status = 'completed',
            result = case when new.status = 'approved' then 'pass' else 'fail' end,
            result_note = nullif(trim(coalesce(new.review_note, '')), ''),
            completed_at = now(), updated_at = now()
        where application_id = new.id
          and status in ('proposed', 'change_requested', 'requested', 'repick_needed', 'confirmed');
    elsif new.status not in ('onsite_pending', 'onsite_failed') then
      update public.onsite_appointments
        set status = 'cancelled', updated_at = now()
        where application_id = new.id
          and status in ('proposed', 'change_requested', 'requested', 'repick_needed', 'confirmed');
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists close_onsite_appointments on public.fhcb_applications;
create trigger close_onsite_appointments
  after update of status on public.fhcb_applications
  for each row execute function public.close_onsite_appointments();


-- ==============================================================================================================
-- 9. Officer notes as a list
-- ==============================================================================================================

-- Officer notes as a list: every note has its author and time, and several administrators can add notes.
--
-- Each existing note from application_notes is copied into the list (author shown as "earlier note").
-- Notes can be added but not edited or deleted, so the list stays a record of who wrote what.
--

create table if not exists public.application_note_entries (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid not null references public.fhcb_applications(id) on delete cascade,
  author_id       uuid,
  author_email    text,
  body            text not null check (length(trim(body)) > 0),
  created_at      timestamptz not null default now()
);

create index if not exists application_note_entries_application_idx
  on public.application_note_entries (application_id, created_at);

alter table public.application_note_entries enable row level security;

drop policy if exists "admin reads note entries" on public.application_note_entries;
create policy "admin reads note entries" on public.application_note_entries
  for select to authenticated using (public.is_admin());

drop policy if exists "admin adds note entries" on public.application_note_entries;
create policy "admin adds note entries" on public.application_note_entries
  for insert to authenticated with check (public.is_admin());

-- the author is taken from the signed-in user, never from what the browser sends
create or replace function public.stamp_note_entry()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- a signed-in user cannot choose the author or the time; the one-off copy below runs without a user
  if auth.uid() is not null then
    new.author_id := auth.uid();
    new.author_email := auth.jwt() ->> 'email';
    new.created_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists stamp_note_entry on public.application_note_entries;
create trigger stamp_note_entry
  before insert on public.application_note_entries
  for each row execute function public.stamp_note_entry();

-- carry over the notes written so far
insert into public.application_note_entries (application_id, author_id, author_email, body, created_at)
select n.application_id, null, null, n.note, coalesce(n.updated_at, now())
from public.application_notes n
where length(trim(coalesce(n.note, ''))) > 0
  and not exists (select 1 from public.application_note_entries e where e.application_id = n.application_id);


-- ==============================================================================================================
-- 10. Appointment letter: signature copy on each appointment
-- ==============================================================================================================

-- Appointment letter: each on-site appointment keeps a copy of the signer's name, title and signature image, taken when the
-- administrator offers or confirms the date. The letter the applicant downloads then always shows the signature it was
-- issued with, even if the administrator changes their signature later (same approach as reports and certificates).

alter table public.onsite_appointments add column if not exists signature jsonb;


-- ==============================================================================================================
-- 11. Clear data (Admin > Clear documents)
-- ==============================================================================================================

-- Lets an administrator delete chosen data: whole applications (with everything attached to them) or only one kind of record
-- (reports, appointments, certificates, officer notes, AI checks, status history), for all applications or for selected ones.
-- Administrators, their signatures and the settings are never touched. Only an administrator can call it, and only with that
-- administrator's own account password, which is checked here in the database so it cannot be skipped from the browser. Each
-- use is recorded in data_reset_log, which this function never deletes, so there is always a trace of who deleted what.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.data_reset_log (
  id            uuid primary key default gen_random_uuid(),
  admin_id      uuid,
  admin_email   text,
  reset_at      timestamptz not null default now(),
  deleted       jsonb not null
);

alter table public.data_reset_log add column if not exists categories text[];
alter table public.data_reset_log add column if not exists application_ids uuid[];

alter table public.data_reset_log enable row level security;

drop policy if exists "admin reads reset log" on public.data_reset_log;
create policy "admin reads reset log" on public.data_reset_log
  for select to authenticated using (public.is_admin());

drop function if exists public.reset_all_data(text);
drop function if exists public.clear_data(text, text[], uuid[]);

-- p_categories: any of applications, reports, appointments, certificates, notes, ai_reviews, history
-- p_application_ids: null means every application; otherwise only those applications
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


-- ==============================================================================================================
-- 12. Form review
-- ==============================================================================================================

-- Form review: what an administrator decided about each of the six application forms.
--   ok     the form was checked and is fine
--   issue  the form needs a fix; the note says which answers (it is ticked for you when the application is returned for correction)
-- The marks are shared by all administrators. Applicants never see this table. The marks with a fix to make are cleared when
-- the applicant resubmits, so those forms are checked again.
create table if not exists public.application_form_reviews (
  application_id    uuid not null references public.fhcb_applications(id) on delete cascade,
  form_no           integer not null check (form_no between 1 and 6),
  status            text not null check (status in ('ok', 'issue')),
  note              text not null default '',
  reviewed_by       uuid default auth.uid(),
  reviewed_by_email text,
  reviewed_at       timestamptz not null default now(),
  primary key (application_id, form_no)
);

alter table public.application_form_reviews enable row level security;

drop policy if exists "admin manages form reviews" on public.application_form_reviews;
create policy "admin manages form reviews" on public.application_form_reviews
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.clear_form_flags_on_resubmit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status = 'needs_correction' and new.status = 'submitted' then
    delete from public.application_form_reviews where application_id = new.id and status = 'issue';
  end if;
  return new;
end;
$$;

drop trigger if exists clear_form_flags_on_resubmit on public.fhcb_applications;
create trigger clear_form_flags_on_resubmit
  after update of status on public.fhcb_applications
  for each row execute function public.clear_form_flags_on_resubmit();


-- ==============================================================================================================
-- 13. Assessors
-- ==============================================================================================================

-- The assessors who visit on-site, kept as a list by the administrators. When an appointment is made the administrator ticks
-- who will go; the names are copied into the appointment as text (onsite_appointments.assessor_names, one per line), so a
-- letter that was already issued does not change when someone is renamed or removed. "active" = false hides someone from new
-- appointments without losing the record. Applicants never see this table, only the names in their own letter.
create table if not exists public.assessors (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (length(trim(name)) > 0),
  role       text not null default '',
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.assessors enable row level security;

drop policy if exists "admin manages assessors" on public.assessors;
create policy "admin manages assessors" on public.assessors
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
-- A certificate names the scopes it covers: an application without any cannot pass.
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

-- Assessment results require a submitted, confirmed appointment.
create or replace function public.guard_assessment_result()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'onsite_pending' and new.status in ('approved', 'onsite_failed') then
    perform 1 from public.onsite_appointments
      where application_id = new.id and status = 'confirmed'
        and sent_at is not null and scheduled_at is not null
      for update;
    if not found then
      raise exception 'Submit a confirmed appointment before recording the assessment result';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists guard_assessment_result on public.fhcb_applications;
create trigger guard_assessment_result before update of status on public.fhcb_applications
for each row execute function public.guard_assessment_result();

create or replace function public.can_write_application_document(object_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.fhcb_applications a
    where a.id::text = split_part(object_name, '/', 2)
      and a.user_id = auth.uid()
      and split_part(object_name, '/', 1) = auth.uid()::text
      and a.status in ('draft', 'needs_correction')
      and not exists (select 1 from public.payments p where p.application_id = a.id and p.status = 'pending')
  );
$$;


-- ==============================================================================================================
-- 14. Uploaded files can only change while the application can be edited
-- ==============================================================================================================

-- An applicant uploads into "<user id>/<application id>/...". Before this section the storage policies only checked the first
-- folder, so an applicant could replace a document after paying, after the review, even after the certificate was issued, and
-- the reviewer would see the new file without any sign that it changed. Now a file can be added or replaced only while the
-- application is a draft with no payment started, or while it was returned for correction.
create or replace function public.can_upload_to(p_application_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.fhcb_applications a
    where a.id::text = p_application_id
      and a.user_id = auth.uid()
      and (
        a.status = 'needs_correction'
        or (a.status = 'draft'
            and not exists (select 1 from public.payments p
                            where p.application_id = a.id and p.status in ('pending', 'successful')))
      )
  );
$$;

revoke all on function public.can_upload_to(text) from public, anon;
grant execute on function public.can_upload_to(text) to authenticated;

drop policy if exists "owner uploads" on storage.objects;
create policy "owner uploads" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'documents'
              and (storage.foldername(name))[1] = auth.uid()::text
              and public.can_upload_to((storage.foldername(name))[2]));

drop policy if exists "owner replaces files" on storage.objects;
create policy "owner replaces files" on storage.objects
  for update to authenticated
  using (bucket_id = 'documents'
         and (storage.foldername(name))[1] = auth.uid()::text
         and public.can_upload_to((storage.foldername(name))[2]))
  with check (bucket_id = 'documents'
              and (storage.foldername(name))[1] = auth.uid()::text
              and public.can_upload_to((storage.foldername(name))[2]));

-- Admin > Clear documents removes the files of deleted applications; without this policy storage refused every delete.
drop policy if exists "admin deletes documents" on storage.objects;
drop policy if exists "admin deletes files" on storage.objects;
create policy "admin deletes files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'documents' and public.is_admin());

-- ==============================================================================================================
-- 15. Workflow: one way at a time
-- ==============================================================================================================

-- The status of an application moves only along the allowed steps (enforced here, not only on the screen); reopening an approved or
-- rejected application clears its form review marks; approving again re-issues the certificate (same number, new date and signatory).

-- ---------------------------------------------------------------------------------------------------------------------------
-- 1. Allowed moves
-- ---------------------------------------------------------------------------------------------------------------------------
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

-- The latest AI check can stand in for the six form reviews. These two functions say what that check allows; they follow
-- isReviewCurrent() and aiPassed() in src/lib/aiFindings.js. Only the ai-review function (service role) can write ai_reviews.
-- "current": finished, and made after the applicant last sent the application in.
create or replace function public.ai_check_current(p_application_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select r.status = 'done'
       and r.finished_at > greatest(
             coalesce((select max(e.created_at) from public.application_events e
                        where e.application_id = p_application_id and e.to_status = 'submitted'), '-infinity'::timestamptz),
             coalesce((select max(p.created_at) from public.payments p
                        where p.application_id = p_application_id and p.status = 'successful'), '-infinity'::timestamptz))
      from public.ai_reviews r
     where r.application_id = p_application_id
     order by r.created_at desc
     limit 1), false);
$$;

-- "passed": current, nothing to look at anywhere, and every uploaded file was read and found fine.
create or replace function public.ai_check_passed(p_application_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  found jsonb;
  documents jsonb;
  uploads jsonb;
begin
  if not public.ai_check_current(p_application_id) then
    return false;
  end if;
  select r.result into found from public.ai_reviews r
   where r.application_id = p_application_id order by r.created_at desc limit 1;
  documents := coalesce(found -> 'documents', '[]'::jsonb);

  if jsonb_array_length(coalesce(found -> 'missing', '[]'::jsonb)) > 0
     or jsonb_array_length(coalesce(found -> 'cross', '[]'::jsonb)) > 0
     or jsonb_array_length(coalesce(found -> 'forms', '[]'::jsonb)) > 0 then
    return false;
  end if;
  if exists (select 1 from jsonb_array_elements(documents) d
              where coalesce(d ->> 'failed', 'false') = 'true'
                 or coalesce(d ->> 'readable', 'false') <> 'true'
                 or coalesce(d ->> 'verdict', '') <> 'ok'
                 or jsonb_array_length(coalesce(d -> 'issues', '[]'::jsonb)) > 0) then
    return false;
  end if;

  select coalesce(jsonb_agg(u), '[]'::jsonb) into uploads
    from public.fhcb_applications a
    cross join lateral (values (a.form1), (a.form2), (a.form3), (a.form4), (a.form5), (a.form6)) as f(form)
    cross join lateral jsonb_array_elements(case when jsonb_typeof(f.form -> 'uploads') = 'array' then f.form -> 'uploads' else '[]'::jsonb end) as u
   where a.id = p_application_id;

  return jsonb_array_length(uploads) > 0
     and jsonb_array_length(documents) >= jsonb_array_length(uploads)
     and not exists (select 1 from jsonb_array_elements(uploads) u
                      where not exists (select 1 from jsonb_array_elements(documents) d where d ->> 'file' = u ->> 'name'));
end;
$$;
revoke all on function public.ai_check_current(uuid) from public, anon, authenticated;
revoke all on function public.ai_check_passed(uuid) from public, anon, authenticated;

create or replace function public.guard_application_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  paid boolean;
begin
  if auth.uid() is null then
    return new;
  end if;

  if public.is_admin() then
    if tg_op = 'INSERT' then
      raise exception 'Administrators review applications; they do not create them' using errcode = '42501';
    end if;

    new.id := old.id;
    new.user_id := old.user_id;
    new.application_code := old.application_code;
    new.created_at := old.created_at;
    new.current_step := old.current_step;
    new.form1 := old.form1;
    new.form2 := old.form2;
    new.form3 := old.form3;
    new.form4 := old.form4;
    new.form5 := old.form5;
    new.form6 := old.form6;

    if new.status is distinct from old.status then
      if old.status = 'draft' or new.status = 'draft' then
        raise exception 'Only the payment process moves an application out of draft' using errcode = '42501';
      end if;
      select exists (select 1 from public.payments p where p.application_id = old.id and p.status = 'successful')
        into paid;
      if not paid then
        raise exception 'This application has no successful payment and cannot be reviewed' using errcode = '42501';
      end if;
      if not public.status_move_allowed(old.status, new.status) then
        raise exception 'An application cannot move from % to %', old.status, new.status using errcode = '42501';
      end if;
      if old.status in ('submitted', 'under_review')
         and new.status in ('approved', 'onsite_pending', 'needs_correction', 'rejected')
         and (select count(*) from public.application_form_reviews where application_id = old.id) <> 6
         -- or the AI check instead: passed with nothing to look at (a form flagged by hand still stops a pass), or,
         -- for sending the application back only, any finished check of what was submitted
         and not (public.ai_check_passed(old.id)
                  and not (new.status in ('approved', 'onsite_pending')
                           and exists (select 1 from public.application_form_reviews
                                        where application_id = old.id and status = 'issue')))
         and not (new.status = 'needs_correction' and public.ai_check_current(old.id)) then
        raise exception 'All six forms must be reviewed, or the AI check passed, before deciding on the application' using errcode = '42501';
      end if;
      new.reviewed_by := auth.uid();
      new.reviewed_at := now();
    else
      new.reviewed_by := old.reviewed_by;
      new.reviewed_at := old.reviewed_at;
    end if;
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.review_note := null;
    new.reviewed_by := null;
    new.reviewed_at := null;
    return new;
  end if;

  new.review_note := old.review_note;
  new.reviewed_by := old.reviewed_by;
  new.reviewed_at := old.reviewed_at;
  new.application_code := old.application_code;
  new.created_at := old.created_at;

  if new.status is distinct from old.status then
    -- the only change an applicant may cause: resubmit_application() sends a returned, already paid application back to review
    if old.status = 'needs_correction'
       and new.status = 'submitted'
       and current_setting('app.resubmit', true) = old.id::text then
      new.review_note := null;
      return new;
    end if;
    raise exception 'The status can only be changed by the payment and review process'
      using errcode = '42501';
  end if;

  -- an application returned for correction was already paid for: the applicant may edit it without the payment lock
  if old.status <> 'needs_correction'
     and exists (select 1 from public.payments p
                 where p.application_id = old.id and p.status in ('pending', 'successful'))
     and (to_jsonb(new) - 'updated_at') is distinct from (to_jsonb(old) - 'updated_at') then
    raise exception 'This application is locked because a payment has been started'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_application_write on public.fhcb_applications;
create trigger guard_application_write
  before insert or update on public.fhcb_applications
  for each row execute function public.guard_application_write();

-- ---------------------------------------------------------------------------------------------------------------------------
-- 2. Reopening starts the review marks again
-- ---------------------------------------------------------------------------------------------------------------------------
create or replace function public.clear_form_reviews_on_reopen()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.status in ('approved', 'rejected') and new.status in ('under_review', 'submitted') then
    delete from public.application_form_reviews where application_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists clear_form_reviews_on_reopen on public.fhcb_applications;
create trigger clear_form_reviews_on_reopen
  after update of status on public.fhcb_applications
  for each row execute function public.clear_form_reviews_on_reopen();

-- ---------------------------------------------------------------------------------------------------------------------------
-- 3. Certificates are issued again when the application is approved again
-- ---------------------------------------------------------------------------------------------------------------------------
-- The first approval issues the certificate. If the application is reopened and approved again, the certificate keeps its number
-- and gets today's date, a new expiry, the current signatory and a fresh copy of the organisation details; the re-issue is recorded.
-- The provisional certificate is issued once when the documents pass; it is re-issued only when the application is reopened and
-- passes the documents again, not for each new on-site round.
create or replace function public.issue_certificate_on_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  signer jsonb;
  wanted text;
  existing_id uuid;
begin
  if new.status is distinct from old.status and new.status in ('onsite_pending', 'approved') then
    select jsonb_build_object('image', s.image, 'prefix', s.prefix, 'beside', s.prefix_beside, 'name', s.name, 'title', s.title)
      into signer
      from public.signature_defaults d
      join public.signatories s on s.id = d.signatory_id
      where d.doc_type = 'certificate';

    wanted := case when new.status = 'onsite_pending' then 'provisional' else 'full' end;
    select id into existing_id from public.application_certificates where application_id = new.id and kind = wanted;

    if existing_id is null then
      -- checked first because the number is taken from the sequence when the row is built
      if wanted = 'provisional' then
        insert into public.application_certificates (application_id, kind, remark, signature, snapshot)
        values (new.id, 'provisional', 'On-site assessment pending', signer, public.certificate_snapshot(new.id));
      else
        insert into public.application_certificates (application_id, kind, signature, snapshot, expires_at)
        values (new.id, 'full', signer, public.certificate_snapshot(new.id), now() + interval '3 years');
      end if;
    elsif wanted = 'full' or old.status <> 'onsite_failed' then
      update public.application_certificates
         set signature = signer,
             snapshot = public.certificate_snapshot(new.id),
             issued_at = now(),
             expires_at = case when wanted = 'full' then now() + interval '3 years' else null end,
             reissued = reissued || jsonb_build_array(jsonb_build_object(
               'at', now(),
               'by', case when wanted = 'full' then 'System: approved again' else 'System: documents passed again' end))
       where id = existing_id;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists issue_certificate_on_status on public.fhcb_applications;
create trigger issue_certificate_on_status
  after update of status on public.fhcb_applications
  for each row execute function public.issue_certificate_on_status();


-- ==============================================================================================================
-- 16. Form review: the answers that need a fix
-- ==============================================================================================================

-- A reviewer can flag a single answer or document inside a form, each with its own reason ({ key, label, reason }; the key
-- "general" holds a note about the form as a whole). The readable note is written from this list by the website.
alter table public.application_form_reviews add column if not exists items jsonb not null default '[]'::jsonb;


-- ==============================================================================================================
-- 17. Officer notes: the reason behind a decision
-- ==============================================================================================================

-- A note written while deciding (approve, reject, return, pass the documents, reopen) is stored with the status it led to, so the
-- history can show why next to what. Applicants never see these notes.
alter table public.application_note_entries add column if not exists to_status text;


-- ==============================================================================================================
-- 18. Email notifications (outbox + triggers; sent by the send-email Edge Function)
-- ==============================================================================================================

-- Email notifications: every event that should send an email is written to email_outbox by a trigger.
-- The send-email Edge Function (called by the send_email_on_outbox_insert trigger below) sends the row and marks it sent.
-- A failure to queue an email never blocks the action itself (each trigger swallows its own errors).

create table if not exists public.email_outbox (
  id             uuid primary key default gen_random_uuid(),
  kind           text not null,
  application_id uuid references public.fhcb_applications(id) on delete cascade,
  to_email       text not null,
  subject        text not null,
  body           text not null,
  link_path      text,
  created_at     timestamptz not null default now(),
  sent_at        timestamptz,
  error          text
);
alter table public.email_outbox enable row level security;
alter table public.email_outbox add column if not exists attempts integer not null default 0;
alter table public.email_outbox add column if not exists next_attempt_at timestamptz;
alter table public.email_outbox alter column next_attempt_at set default (now() + interval '1 minute');
create index if not exists email_outbox_retry_idx on public.email_outbox(next_attempt_at)
  where sent_at is null and next_attempt_at is not null;
drop policy if exists "admin reads email outbox" on public.email_outbox;
create policy "admin reads email outbox" on public.email_outbox for select to authenticated using (public.is_admin());

create or replace function public._queue_applicant_email(app_id uuid, kind_ text, subject_ text, body_ text, link_ text)
returns void language plpgsql security definer set search_path = public, auth as $$
declare addr text;
begin
  select u.email into addr from public.fhcb_applications a join auth.users u on u.id = a.user_id where a.id = app_id;
  if addr is null then return; end if;
  insert into public.email_outbox (kind, application_id, to_email, subject, body, link_path)
  values (kind_, app_id, addr, subject_, body_, link_);
end;
$$;

-- 1. Application status changes. The applicant is told only when something is waiting for them or a result is in (the "under review"
--    step is not mailed, and a request for corrections is mailed with its report, see 2). Administrators get no email: new and
--    corrected applications show in the bell of the admin pages.
create or replace function public.email_on_status_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  msg text;
  subj text;
begin
  if new.status is not distinct from old.status then return new; end if;
  begin
    subj := case new.status
      when 'onsite_pending' then 'Your application moves to the on-site assessment'
      when 'onsite_failed' then 'On-site assessment: action required'
      when 'approved' then 'Your application has been approved'
      when 'rejected' then 'Decision on your application'
      else null end;
    if subj is not null then
      msg := case new.status
        when 'onsite_pending' then 'The documents of application ' || new.application_code || ' have passed. The next step is the on-site assessment. Open your dashboard for the details.'
        when 'onsite_failed' then 'The on-site assessment of application ' || new.application_code || ' needs follow-up. Open your dashboard for the details.'
        when 'approved' then 'Application ' || new.application_code || ' has been approved. Your certificate is available on your dashboard.'
        else 'A decision was made on application ' || new.application_code || '. Open your dashboard for the details.' end;
      perform public._queue_applicant_email(new.id, 'status_' || new.status, subj, msg, '/dashboard');
    end if;
  exception when others then
    raise warning 'email_on_status_change: %', sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists email_on_status_change on public.fhcb_applications;
create trigger email_on_status_change after update of status on public.fhcb_applications
  for each row execute function public.email_on_status_change();

-- 2. A report sent to the applicant.
create or replace function public.email_on_report_sent()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'sent' and new.sent_at is not null and old.sent_at is null then
    begin
      perform public._queue_applicant_email(new.application_id, 'report_sent',
        'New report: ' || coalesce(nullif(new.title, ''), 'Review report'),
        'The council sent you a report about your application. Open it to see what has to be done.',
        '/report/' || new.id);
    exception when others then
      raise warning 'email_on_report_sent: %', sqlerrm;
    end;
  end if;
  return new;
end;
$$;
drop trigger if exists email_on_report_sent on public.application_reports;
create trigger email_on_report_sent after update of sent_at on public.application_reports
  for each row execute function public.email_on_report_sent();

-- 3. Payment received: the receipt, which also tells the applicant that the council has the application.
create or replace function public.email_on_payment()
returns trigger language plpgsql security definer set search_path = public as $$
declare code text;
begin
  if new.status = 'successful' and (tg_op = 'INSERT' or old.status is distinct from 'successful') then
    begin
      select application_code into code from public.fhcb_applications where id = new.application_id;
      perform public._queue_applicant_email(new.application_id, 'receipt',
        'Payment received: your receipt',
        'We received your payment of ' || to_char(new.amount_satang / 100.0, 'FM999,999,990.00') || ' ' || upper(new.currency)
          || '. Application ' || coalesce(code, '') || ' is now with the council and will be reviewed. Your receipt is ready.',
        '/receipt/' || new.application_id);
    exception when others then
      raise warning 'email_on_payment: %', sqlerrm;
    end;
  end if;
  return new;
end;
$$;
drop trigger if exists email_on_payment on public.payments;
create trigger email_on_payment after insert or update of status on public.payments
  for each row execute function public.email_on_payment();

-- 4. Sending. Every new outbox row calls the send-email Edge Function (through pg_net) with only the id of the row. The function reads the
--    recipient and the text from the database and sends the row once, so no secret is kept in the database. Queueing never blocks the action.
create extension if not exists pg_net;
create or replace function public.notify_send_email()
returns trigger language plpgsql security definer set search_path = public, extensions, net as $$
begin
  begin
    perform net.http_post(
      url := public.edge_functions_url() || '/send-email',
      headers := jsonb_build_object('Content-Type', 'application/json'),
      body := jsonb_build_object('record', jsonb_build_object('id', new.id)),
      timeout_milliseconds := 5000
    );
  exception when others then
    raise warning 'notify_send_email: %', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function public.notify_send_email() from public, anon, authenticated;
drop trigger if exists send_email_on_outbox_insert on public.email_outbox;
create trigger send_email_on_outbox_insert after insert on public.email_outbox
  for each row execute function public.notify_send_email();

-- 5. Public bucket for the email header picture (upload cicot-letterhead.webp or .jpg into it).
insert into storage.buckets (id, name, public) values ('public-assets', 'public-assets', true)
  on conflict (id) do update set public = true;

-- 6. Sending again the emails that failed (pg_cron, every 5 minutes).
create extension if not exists pg_cron;
alter table public.email_outbox add column if not exists retries integer not null default 0;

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

select cron.unschedule('retry-failed-emails') where exists (select 1 from cron.job where jobname = 'retry-failed-emails');
select cron.schedule('retry-failed-emails', '*/5 * * * *', 'select public.retry_failed_emails()');

-- ==============================================================================================================
-- 19. API access
-- ==============================================================================================================

-- SQL privileges let the API reach these tables. The policies above restrict rows by role and ownership.
grant select on public.admins, public.ai_reviews, public.application_certificates,
  public.application_events, public.data_reset_log, public.email_outbox to authenticated;
grant select, insert, update on public.fhcb_applications, public.application_notes,
  public.onsite_appointments to authenticated;
grant select, update on public.payments to authenticated;
grant select, insert on public.application_note_entries to authenticated;
grant select, insert, update, delete on public.application_reports, public.application_form_reviews,
  public.assessors, public.signatories, public.signature_defaults to authenticated;

-- An applicant can delete a draft that was never sent (and its uploaded files).
grant delete on public.fhcb_applications to authenticated;

drop policy if exists "owner deletes draft" on public.fhcb_applications;
create policy "owner deletes draft" on public.fhcb_applications
  for delete to authenticated
  using (
    user_id = auth.uid() and status = 'draft'
    and not exists (
      select 1 from public.payments p
       where p.application_id = fhcb_applications.id and p.status in ('successful', 'pending')
    )
  );

drop policy if exists "owner deletes draft files" on storage.objects;
create policy "owner deletes draft files" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.fhcb_applications a
       where a.id::text = (storage.foldername(name))[2] and a.user_id = auth.uid() and a.status = 'draft'
    )
  );

-- Edge Functions use the server-side service role.
grant select on public.admins, public.application_events to service_role;
grant select, update on public.fhcb_applications, public.email_outbox to service_role;
grant select, insert, update, delete on public.ai_reviews, public.payments to service_role;

-- These internal helpers are called by the notification triggers.
drop function if exists public._queue_admin_email(uuid, text, text, text, text);
revoke execute on function public._queue_applicant_email(uuid, text, text, text, text)
  from public, anon, authenticated;

create or replace function public.finish_ai_review(p_review_id uuid, p_result jsonb, p_drafts jsonb)
returns boolean language plpgsql set search_path = public as $$
declare app_id uuid;
begin
  update public.ai_reviews
     set status = 'done', result = p_result, lease_until = null, finished_at = now()
   where id = p_review_id and status = 'running'
   returning application_id into app_id;
  if not found then return false; end if;
  insert into public.application_reports (application_id, source, title, summary, items, verification)
  select app_id, 'ai', draft.title, draft.summary, draft.items, draft.verification
    from jsonb_to_recordset(p_drafts) as draft(title text, summary text, items jsonb, verification jsonb)
  on conflict do nothing;
  return true;
end;
$$;
revoke all on function public.finish_ai_review(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.finish_ai_review(uuid, jsonb, jsonb) to service_role;
grant insert on public.application_reports to service_role;

drop function if exists public.return_application_for_correction(uuid, text, text, jsonb, jsonb);
create or replace function public.return_application_for_correction(
  p_application_id uuid, p_expected_status text, p_message text, p_items jsonb, p_signature jsonb,
  p_verification jsonb default null
) returns uuid language plpgsql set search_path = public as $$
declare event_id uuid;
declare report_id uuid;
begin
  if not public.is_admin() then raise exception 'Administrators only' using errcode = '42501'; end if;
  if coalesce(jsonb_array_length(p_items), 0) = 0 then
    raise exception 'Correction instructions are required' using errcode = '22023';
  end if;
  update public.fhcb_applications set status = 'needs_correction', review_note = p_message
   where id = p_application_id and status = p_expected_status and status in ('submitted', 'under_review');
  if not found then return null; end if;
  select id into strict event_id from public.application_events
   where application_id = p_application_id and to_status = 'needs_correction'
   order by created_at desc, id desc limit 1;
  insert into public.application_reports (application_id, title, summary, items, correction_event_id, verification)
  values (p_application_id, 'Corrections required', coalesce(p_message, ''), p_items, event_id, coalesce(p_verification, '{}'::jsonb))
  returning id into report_id;
  update public.application_reports set status = 'sent', sent_at = now(), updated_at = now(), signature = p_signature
   where id = report_id;
  return report_id;
end;
$$;
revoke all on function public.return_application_for_correction(uuid, text, text, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.return_application_for_correction(uuid, text, text, jsonb, jsonb, jsonb) to authenticated;

create or replace function public.current_correction_items(p_application_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select r.items
  from public.fhcb_applications a
  join lateral (
    select e.id, e.created_at from public.application_events e
    where e.application_id = a.id and e.to_status = 'needs_correction'
    order by e.created_at desc, e.id desc limit 1
  ) round on true
  join public.application_reports r on r.application_id = a.id
    and r.status = 'sent' and r.sent_at >= round.created_at
    and (r.correction_event_id = round.id
         or (r.correction_event_id is null and r.source = 'manual' and r.title = 'Corrections required'))
  where a.id = p_application_id and a.user_id = auth.uid() and a.status = 'needs_correction'
  order by (r.correction_event_id is not null) desc, r.sent_at desc limit 1;
$$;
revoke all on function public.current_correction_items(uuid) from public, anon;
grant execute on function public.current_correction_items(uuid) to authenticated;

commit;


-- Administrator notification read markers
-- หน้าที่ของไฟล์นี้ เพิ่มโครงสร้างแจ้งเตือนของผู้ดูแล
-- Which notifications each administrator has read. The notifications themselves are worked out from the applications,
-- so this table only remembers what was read (one row per administrator and notification).
create table if not exists public.admin_notification_reads (
  user_id  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  alert_id text not null,
  read_at  timestamptz not null default now(),
  primary key (user_id, alert_id)
);
alter table public.admin_notification_reads enable row level security;

drop policy if exists "admin reads own notification marks" on public.admin_notification_reads;
create policy "admin reads own notification marks" on public.admin_notification_reads
  for select to authenticated using (user_id = auth.uid() and public.is_admin());

drop policy if exists "admin marks own notifications read" on public.admin_notification_reads;
create policy "admin marks own notifications read" on public.admin_notification_reads
  for insert to authenticated with check (user_id = auth.uid() and public.is_admin());

drop policy if exists "admin clears own notification marks" on public.admin_notification_reads;
create policy "admin clears own notification marks" on public.admin_notification_reads
  for delete to authenticated using (user_id = auth.uid() and public.is_admin());

grant select, insert, delete on public.admin_notification_reads to authenticated;

notify pgrst, 'reload schema';

-- Backup and restore
-- หน้าที่ของไฟล์นี้ เพิ่ม RPC สำหรับส่งออกและกู้คืนข้อมูลตาราง โดยไฟล์แนบจัดการที่ฝั่งแอป
-- Backup and restore of the whole system data.
--   export_backup()                        every table below as one JSON document (administrators only)
--   restore_backup(password, tables jsonb) puts a backup back: rows with the same key are replaced, nothing is deleted
-- The uploaded files are not in the database: the website saves them in the same backup file and uploads them again on restore.
-- Not included: administrators and login accounts (they stay in Supabase Auth) and the log of deletions.

create or replace function public.export_backup()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only administrators can make a backup' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'format', 'fhcb-backup',
    'version', 1,
    'created_at', now(),
    'tables', jsonb_build_object(
      'signatories',              coalesce((select jsonb_agg(to_jsonb(t)) from public.signatories t), '[]'::jsonb),
      'signature_defaults',       coalesce((select jsonb_agg(to_jsonb(t)) from public.signature_defaults t), '[]'::jsonb),
      'assessors',                coalesce((select jsonb_agg(to_jsonb(t)) from public.assessors t), '[]'::jsonb),
      'fhcb_applications',        coalesce((select jsonb_agg(to_jsonb(t)) from public.fhcb_applications t), '[]'::jsonb),
      'application_events',       coalesce((select jsonb_agg(to_jsonb(t)) from public.application_events t), '[]'::jsonb),
      'payments',                 coalesce((select jsonb_agg(to_jsonb(t)) from public.payments t), '[]'::jsonb),
      'ai_reviews',               coalesce((select jsonb_agg(to_jsonb(t)) from public.ai_reviews t), '[]'::jsonb),
      'application_reports',      coalesce((select jsonb_agg(to_jsonb(t)) from public.application_reports t), '[]'::jsonb),
      'application_certificates', coalesce((select jsonb_agg(to_jsonb(t)) from public.application_certificates t), '[]'::jsonb),
      'onsite_appointments',      coalesce((select jsonb_agg(to_jsonb(t)) from public.onsite_appointments t), '[]'::jsonb),
      'application_note_entries', coalesce((select jsonb_agg(to_jsonb(t)) from public.application_note_entries t), '[]'::jsonb),
      'application_form_reviews', coalesce((select jsonb_agg(to_jsonb(t)) from public.application_form_reviews t), '[]'::jsonb)
    )
  );
end;
$$;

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

revoke all on function public.export_backup() from public, anon;
revoke all on function public.restore_backup(text, jsonb) from public, anon;
grant execute on function public.export_backup() to authenticated;
grant execute on function public.restore_backup(text, jsonb) to authenticated;
notify pgrst, 'reload schema';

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

-- Several administrators: add and remove them from the admin pages, keep a record of who did it, and say who looks after
-- which application. All administrators have the same rights; an assignment warns the others, it does not lock them out.

-- Existing administrators keep an empty "added" date: it is not known.
alter table public.admins add column if not exists added_at timestamptz;
alter table public.admins alter column added_at set default now();
alter table public.admins add column if not exists added_by uuid references auth.users(id) on delete set null;

create table if not exists public.admin_changes (
  id           bigint generated always as identity primary key,
  action       text not null check (action in ('added', 'removed')),
  target_id    uuid not null,
  target_email text,
  by_id        uuid,
  by_email     text,
  at           timestamptz not null default now()
);
alter table public.admin_changes enable row level security;
-- read only: the rows are written by the two functions below
drop policy if exists "admins read admin changes" on public.admin_changes;
create policy "admins read admin changes" on public.admin_changes
  for select to authenticated using (public.is_admin());
revoke all on public.admin_changes from anon, authenticated;
grant select on public.admin_changes to authenticated;

-- The list of administrators with their sign-in address. A function, because the table itself only shows a person their own row
-- (the sign-in check of the website relies on that).
create or replace function public.admin_list()
returns table (user_id uuid, email text, added_at timestamptz, added_by_email text, last_sign_in_at timestamptz)
language plpgsql security definer set search_path = public stable as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  return query
    select a.user_id, u.email::text, a.added_at, b.email::text, u.last_sign_in_at
      from public.admins a
      join auth.users u on u.id = a.user_id
      left join auth.users b on b.id = a.added_by
     order by u.email;
end;
$$;

-- Gives an existing account the administrator rights. The person registers and chooses the password; nobody else sees it.
create or replace function public.admin_add(p_email text)
returns text
language plpgsql security definer set search_path = public as $$
declare
  target record;
begin
  lock table public.admins in share row exclusive mode;
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  select u.id, u.email::text as email, u.email_confirmed_at into target
    from auth.users u where lower(u.email) = lower(trim(p_email)) limit 1;
  if target.id is null then return 'not_found'; end if;
  if exists (select 1 from public.admins a where a.user_id = target.id) then return 'already'; end if;
  -- an address nobody has proved to own gets no rights
  if target.email_confirmed_at is null then return 'unconfirmed'; end if;
  -- an applicant must not end up deciding on their own application
  if exists (select 1 from public.fhcb_applications f where f.user_id = target.id) then return 'has_applications'; end if;
  insert into public.admins (user_id, added_by) values (target.id, auth.uid());
  insert into public.admin_changes (action, target_id, target_email, by_id, by_email)
    values ('added', target.id, target.email, auth.uid(), (select u.email from auth.users u where u.id = auth.uid()));
  return 'added';
end;
$$;

-- Takes the administrator rights away; the account itself stays. Nobody removes themselves, so one administrator always remains.
-- The lock makes two administrators who remove each other at the same moment take turns: the second one is no longer allowed.
create or replace function public.admin_remove(p_user uuid)
returns text
language plpgsql security definer set search_path = public as $$
begin
  lock table public.admins in share row exclusive mode;
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  if p_user = auth.uid() then return 'self'; end if;
  delete from public.admins where user_id = p_user;
  if not found then return 'not_found'; end if;
  insert into public.admin_changes (action, target_id, target_email, by_id, by_email)
    values ('removed', p_user, (select u.email from auth.users u where u.id = p_user), auth.uid(),
            (select u.email from auth.users u where u.id = auth.uid()));
  return 'removed';
end;
$$;

revoke all on function public.admin_list(), public.admin_add(text), public.admin_remove(uuid) from public, anon;
grant execute on function public.admin_list(), public.admin_add(text), public.admin_remove(uuid) to authenticated;

-- Who looks after an application. Kept in its own table so that applicants can neither read nor change it.
create table if not exists public.application_assignments (
  application_id uuid primary key references public.fhcb_applications(id) on delete cascade,
  admin_id       uuid not null references public.admins(user_id) on delete cascade,
  assigned_by    uuid,
  assigned_at    timestamptz not null default now()
);
alter table public.application_assignments enable row level security;
drop policy if exists "admins manage assignments" on public.application_assignments;
create policy "admins manage assignments" on public.application_assignments
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.application_assignments from anon, authenticated;
grant select, insert, update, delete on public.application_assignments to authenticated;

create or replace function public.stamp_assignment()
returns trigger language plpgsql set search_path = public as $$
begin
  new.assigned_by := auth.uid();
  new.assigned_at := now();
  return new;
end;
$$;
drop trigger if exists stamp_assignment on public.application_assignments;
create trigger stamp_assignment before insert or update on public.application_assignments
  for each row execute function public.stamp_assignment();

notify pgrst, 'reload schema';

-- The accounts of the website, for the Users page of the administrators. Read only: nothing here changes an account,
-- and no password or token leaves the database.
create or replace function public.user_list()
returns table (
  user_id uuid,
  email text,
  org_name text,
  created_at timestamptz,
  email_confirmed_at timestamptz,
  last_sign_in_at timestamptz,
  is_admin boolean,
  applications jsonb
)
language plpgsql security definer set search_path = public stable as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  return query
    select u.id,
           u.email::text,
           nullif(trim(u.raw_user_meta_data ->> 'org_name'), ''),
           u.created_at,
           u.email_confirmed_at,
           u.last_sign_in_at,
           exists (select 1 from public.admins a where a.user_id = u.id),
           coalesce(
             (select jsonb_agg(jsonb_build_object('id', f.id, 'code', f.application_code, 'status', f.status) order by f.application_code)
                from public.fhcb_applications f where f.user_id = u.id),
             '[]'::jsonb)
      from auth.users u
     order by u.created_at desc;
end;
$$;

revoke all on function public.user_list() from public, anon;
grant execute on function public.user_list() to authenticated;

notify pgrst, 'reload schema';

-- A name for each administrator, so that the pages can say who looks after an application without showing only an address.
-- Optional: an administrator without a name is shown by the address, as before.
alter table public.admins add column if not exists display_name text;
alter table public.admins drop constraint if exists admins_display_name_short;
alter table public.admins add constraint admins_display_name_short check (char_length(display_name) <= 80);

-- The list now carries the name. The columns of a function cannot be changed in place, so it is made again.
drop function if exists public.admin_list();
create function public.admin_list()
returns table (user_id uuid, email text, added_at timestamptz, added_by_email text, last_sign_in_at timestamptz, display_name text)
language plpgsql security definer set search_path = public stable as $$
begin
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  return query
    select a.user_id, u.email::text, a.added_at, b.email::text, u.last_sign_in_at, a.display_name
      from public.admins a
      join auth.users u on u.id = a.user_id
      left join auth.users b on b.id = a.added_by
     order by lower(coalesce(a.display_name, u.email::text));
end;
$$;

-- Any administrator may name any administrator (all have the same rights). An empty name removes it.
create or replace function public.admin_set_name(p_user uuid, p_name text)
returns text
language plpgsql security definer set search_path = public as $$
declare
  cleaned text := nullif(trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), '');
begin
  if not public.is_admin() then
    raise exception 'Administrators only' using errcode = '42501';
  end if;
  if char_length(cleaned) > 80 then return 'too_long'; end if;
  update public.admins a set display_name = cleaned where a.user_id = p_user;
  if not found then return 'not_found'; end if;
  return 'saved';
end;
$$;

revoke all on function public.admin_list(), public.admin_set_name(uuid, text) from public, anon;
grant execute on function public.admin_list(), public.admin_set_name(uuid, text) to authenticated;

notify pgrst, 'reload schema';
