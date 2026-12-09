begin;

alter table public.order_print_notifications
  add column attempt_count integer not null default 0,
  add column last_attempt_at timestamptz,
  add column last_error text,
  add column provider_message_id text;

create or replace function public.claim_order_print_notification(_order uuid, _event text)
returns boolean language sql security definer set search_path=public as $$
  with claimed as (
    insert into order_print_notifications(order_id,event_key,lease_until,attempt_count,last_attempt_at)
    values(_order,_event,now()+interval '5 minutes',1,now())
    on conflict (order_id,event_key) do update set lease_until=excluded.lease_until,
      attempt_count=order_print_notifications.attempt_count+1,last_attempt_at=excluded.last_attempt_at
      where order_print_notifications.sent_at is null and order_print_notifications.lease_until <= now()
    returning 1
  )
  select exists(select 1 from claimed);
$$;

notify pgrst,'reload schema';
commit;
