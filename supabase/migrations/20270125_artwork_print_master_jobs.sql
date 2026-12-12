begin;
-- One current job per presentation. A retry replaces only a terminal attempt.
create table public.print_master_jobs (
  print_id uuid primary key references public.artwork_prints(id) on delete cascade,
  attempt uuid not null default gen_random_uuid(),
  revision_id uuid,
  requested_by uuid not null,
  preview_key text not null check (preview_key ~ '^[0-9a-f]{64}$'),
  state text not null default 'queued' check(state in ('queued','running','failed','done')),
  queued_at timestamptz not null default now(),
  started_at timestamptz,
  expires_at timestamptz,
  finished_at timestamptz,
  error_code text
);
alter table public.print_master_jobs enable row level security;
revoke all on public.print_master_jobs from public,anon,authenticated;
grant select,insert,update on public.print_master_jobs to service_role;
create index print_master_queue on public.print_master_jobs(queued_at) where state='queued';

create function public.enqueue_print_master(_print uuid,_revision uuid,_actor uuid,_key text)
returns text language plpgsql set search_path=public,pg_temp as $$
declare g print_asset_generations; result text;
begin
  perform 1 from artwork_prints where id=_print for update;
  if not found then raise exception 'invalid_print'; end if;
  select * into g from print_asset_generations where print_id=_print and is_current for update;
  if g.production_file_path is not null then return 'done'; end if;
  if g.revision_id is distinct from _revision then raise exception 'layout_changed'; end if;
  if g.production_status='MASTER_GENERATING' and g.master_lease_until>now() then return 'running'; end if;
  insert into print_master_jobs as j(print_id,revision_id,requested_by,preview_key)
    values(_print,_revision,_actor,_key)
    on conflict(print_id) do update set attempt=gen_random_uuid(),revision_id=_revision,
      requested_by=_actor,preview_key=_key,state='queued',queued_at=now(),started_at=null,
      expires_at=null,finished_at=null,error_code=null
    where j.state in ('failed','done') or (j.state='running' and j.expires_at<=now())
      or (j.state='queued' and j.queued_at<=now()-interval '30 minutes');
  select state into result from print_master_jobs where print_id=_print;
  return result;
end $$;

create function public.next_print_master_job(_only uuid default null)
returns setof public.print_master_jobs language plpgsql set search_path=public,pg_temp as $$
begin
  update print_master_jobs set state='failed',finished_at=now(),error_code='master_interrupted'
    where (state='running' and expires_at<=now()) or (state='queued' and queued_at<=now()-interval '30 minutes');
  return query
    update print_master_jobs set state='running',started_at=now(),expires_at=now()+interval '10 minutes'
    where print_id=(select print_id from print_master_jobs where state='queued' and (_only is null or print_id=_only)
      order by queued_at,print_id limit 1 for update skip locked)
    returning *;
end $$;
revoke all on function public.enqueue_print_master(uuid,uuid,uuid,text),public.next_print_master_job(uuid) from public,anon,authenticated;
grant execute on function public.enqueue_print_master(uuid,uuid,uuid,text),public.next_print_master_job(uuid) to service_role;
commit;
