-- Optional while a full pass is behind pace. Run only after installing the
-- guarded daily dispatcher and four-way cold order under this same cron owner.
-- Poll capacity every two seconds. A poll does not authorize a provider call.
do $$
begin
  if (select count(*) from cron.job where jobname='target-audit')<>1
    or not exists(select 1 from cron.job where jobname='target-audit' and active
      and username=current_user and schedule in ('8 seconds','2 seconds')
      and command='select public.dispatch_target_check()') then
    raise exception 'Expected the existing cold dispatcher under the current cron owner';
  end if;
  if not exists(select 1 from public.target_checks where cold_position is not null)
     or not exists(select 1 from public.target_checks where status='queued' or due_at<=now()) then
    raise exception 'No active cold pass with a backlog';
  end if;
  if exists(select 1 from public.target_checks where status='rate_limited'
      and completed_at>now()-interval '1 hour') then
    raise exception 'Recent provider throttle. Keep the slower schedule.';
  end if;
  perform cron.schedule('target-audit','2 seconds','select public.dispatch_target_check()');
end $$;
