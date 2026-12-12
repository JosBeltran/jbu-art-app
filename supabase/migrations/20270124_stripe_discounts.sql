begin;
alter table public.orders add column stripe_subtotal numeric(15,2),
 add column stripe_discount numeric(15,2), add column stripe_promotion_code text;

-- Written by the verified webhook only. Retries share a single receipt.
create table public.stripe_discount_receipts (
 session_id text primary key, currency text not null check(currency in ('MXN','USD')),
 subtotal bigint not null, discount bigint not null check(discount>0 and discount<=subtotal),
 shipping bigint not null check(shipping>=0), total bigint not null check(total=subtotal-discount+shipping),
 code text, fx numeric not null check(fx>0)
);
alter table public.stripe_discount_receipts enable row level security;
revoke all on public.stripe_discount_receipts from public,anon,authenticated;
grant select,insert on public.stripe_discount_receipts to service_role;

-- Alphabetically after snapshot_order_shipping. The order is inserted with
-- final payment values in the same transaction as its items and inventory.
create function public.store_stripe_discount() returns trigger language plpgsql
security definer set search_path=public,pg_temp as $$
declare r public.stripe_discount_receipts%rowtype;
begin
 if new.stripe_session_id is null or new.payment_method <> 'stripe' then return new; end if;
 select * into r from public.stripe_discount_receipts where session_id=new.stripe_session_id;
 if not found then return new; end if;
 if r.shipping <> coalesce(new.shipping_amount,0)*100 then raise exception 'discount_shipping_mismatch'; end if;
 new.stripe_subtotal:=r.subtotal/100.0;
 new.stripe_discount:=r.discount/100.0;
 new.stripe_promotion_code:=r.code;
 new.charged_amount:=r.total/100.0;
 new.charged_currency:=r.currency;
 new.total_amount_mxn:=round((r.subtotal-r.discount)/r.fx)/100.0+coalesce(new.shipping_amount_mxn,0);
 return new;
end $$;
revoke all on function public.store_stripe_discount() from public;
create trigger stripe_discount_snapshot before insert on public.orders
 for each row execute function public.store_stripe_discount();
commit;
