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
