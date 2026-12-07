begin;

-- A guest has no Auth identity. The verified Stripe webhook already associates
-- the checkout with the resulting order and Stripe-verified email.
alter table public.fine_art_checkouts
  alter column buyer_id drop not null,
  add column curation_snapshot jsonb check (
    curation_snapshot is null or (
      jsonb_typeof(curation_snapshot) = 'object'
      and octet_length(curation_snapshot::text) <= 65536
    )
  ),
  add constraint guest_fine_art_requires_curation
    check (buyer_id is not null or curation_snapshot is not null);

create function public.prevent_curated_checkout_snapshot_changes() returns trigger
language plpgsql set search_path=public as $$
begin
  if new.curation_snapshot is distinct from old.curation_snapshot then
    raise exception 'immutable_fine_art_snapshot';
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_curated_checkout_snapshot_changes() from public,anon,authenticated;

create trigger curated_checkout_snapshot_immutable before update of curation_snapshot
on public.fine_art_checkouts for each row execute function public.prevent_curated_checkout_snapshot_changes();

notify pgrst, 'reload schema';
commit;
