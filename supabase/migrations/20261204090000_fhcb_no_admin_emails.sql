-- Administrators no longer get an email when an application is submitted or corrected: the bell of the admin pages shows both.
-- The applicant emails stay as they are.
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

drop function if exists public._queue_admin_email(uuid, text, text, text, text);

-- Administrator emails that were queued but never sent would go out once e-mail is configured: remove them.
-- Emails that were already sent stay as history.
delete from public.email_outbox where kind in ('admin_new', 'admin_corrected') and sent_at is null;

notify pgrst, 'reload schema';
