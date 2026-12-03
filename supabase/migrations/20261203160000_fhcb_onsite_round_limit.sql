-- An application gets at most three on-site assessment rounds. Existing rows are left as they are.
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
notify pgrst, 'reload schema';
