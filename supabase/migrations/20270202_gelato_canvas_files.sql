begin;
create table public.gelato_canvas_files (
  file_key text primary key,
  job_id uuid not null references public.catalog_fulfillment_jobs(id),
  revision_id uuid not null,
  uid text not null,
  plan jsonb not null,
  state text not null default 'queued' check(state in ('queued','running','ready','failed')),
  attempt uuid,
  started_at timestamptz,
  created_at timestamptz not null default now(),
  source_path text,
  storage_path text,
  error_code text,
  check(state <> 'ready' or (source_path is not null and storage_path is not null))
);
create index gelato_canvas_pending on public.gelato_canvas_files(created_at) where state in ('queued','running');
alter table public.gelato_canvas_files enable row level security;
revoke all on public.gelato_canvas_files from public,anon,authenticated;
grant select,insert,update on public.gelato_canvas_files to service_role;

create function public.claim_canvas_file() returns setof public.gelato_canvas_files
language sql set search_path=public as $$
  update gelato_canvas_files set state='running',attempt=gen_random_uuid(),started_at=now()
  where file_key=(
    select file_key from gelato_canvas_files
    where state='queued' or (state='running' and started_at < now()-interval '12 minutes')
    order by created_at limit 1 for update skip locked
  ) returning *;
$$;
revoke all on function public.claim_canvas_file() from public,anon,authenticated;
grant execute on function public.claim_canvas_file() to service_role;
commit;
