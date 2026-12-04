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
