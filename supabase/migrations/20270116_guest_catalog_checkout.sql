-- A guest cart and a guest curation use the same service-only checkout.
-- The signed Stripe webhook associates either purchase with the buyer email.
alter table public.fine_art_checkouts
  drop constraint if exists guest_fine_art_requires_curation;
