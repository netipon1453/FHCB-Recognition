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
