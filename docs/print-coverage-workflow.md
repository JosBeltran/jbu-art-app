# Connected Artwork Print Coverage workflow

Coverage remains `/admin/prints?coverage=1`; no separate bulk job system or new database table is introduced.

1. Select an artwork or earlier state. Archived works are excluded and the generation endpoint refuses Coverage requests for archived works.
2. Generate previews: A4–A0 and 5%, 10%, 15% are selected initially. The existing preview generator reuses prepared prints, reports conflicting duplicates for review and retries failed activations.
3. If prints are disabled, use **Mark available for prints** in the same area. Admin verification happens before the service client writes only `allows_prints`; zero-row updates fail and original sale state is never changed.
4. Review previews and save/activate through the existing confirmation.
5. Continue to Product Studio for MX or US. The URL supplies the exact artwork UUID, country, Gelato and the usual presentation filter. Country and filter remain editable. The filter recognizes only supplier-backed 200 gsm uncoated, 250 gsm uncoated/archival and framed poster wood/aluminum definitions; it does not invent supplier sizes or products. Existing all-valid-combinations selection remains unchanged.
6. Existing sessions are paginated, scoped to the artwork and country when arriving from Coverage. Existing drafts can continue publication. Creating another session when there is existing work requires explicit acknowledgment, not silent deduplication of distinct supplier configurations.
7. Quotes, margins, draft saving and publication keep their existing confirmations. No supplier order is placed and no entire inventory is automatically published.

## Progress meaning

Coverage displays counts of unique active variants in published products with positive current storefront prices from active price books, per MX/US country. This is a persisted read projection, not a local browser checkbox. It does **not** assert every paper/frame/size/border combination is complete or that the supplier is ready to fulfill it. Supplier validity, publication checks, public discovery and shipping remain authoritative.

The coverage list can show all non-archived works, size gaps, or works lacking recorded market publication. Prepared previews and country publication are separate indicators.

## Verification

- Unit tests cover 5/10/15 coverage, exact country/artwork handoff, distinct market counts, price validity, preset filtering, archived-work refusal, zero-row activation refusal and existing-session confirmation.
- Existing Coverage generation tests cover reuse of prepared previews and failed-activation retry without rewriting assets.
- Isolated real-component browser test exercised desktop Spanish and mobile English with mocked API responses. No real Admin save, Gelato quote or production publication was performed.
