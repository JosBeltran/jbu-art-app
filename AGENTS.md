<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

- Admin artwork creation and editing share ArtworkIdentityFields and artworkIdentityPayload; kind and profile identity stay independent of editions, prints and immutable certificates.
- Admin desktop navigation uses Carbon's controlled rail with matching content offset; only the header toggle expands it, leaving icons available when collapsed.
- Admin shell and artwork creation use the session-scoped is_jbu_admin RPC; never infer privileges from profile fields or public email lists.

- Built-in outdoor promotion presets live in lib/promo/presets.js; render CLIXMEDIA through its native canvas branch and timeline so existing presets remain unchanged and its last four seconds stay static.
- Keep historical Admin READY FOR CLAIM eligibility in lib/adminReadyForClaim.js and enforce it in the list's server query; this isolates operational rules from shared sale and certificate eligibility.

- Public discovery uses getArtworks and the shared effective Series predicate; direct SKU and certificate routes remain separate to preserve preview and verification access.
- Certificate reads share the explicit artwork-to-profile FK join and normalization; transactional RPCs recheck the locked profile name so immutable snapshots cannot capture a stale or missing linked author.
- Admin order operations use a server API with verified separate-role authorization, an operational-field allowlist, and persisted-row readback; never infer success from an error-free zero-row update.

- Collector and Admin preview share lib/collection/data.js and CollectionView; Admin preview requires a verified separate user_roles row, disables mutations, and never labels privileged reads as RLS checks or changes target sessions.

- Accepted offers and auction winners share lib/payments projections, the existing checkout builder and the existing winner visual block; no sale-opportunity entity is allowed.
- finalize_pending_purchase atomically extends existing winner order/item fulfillment to accepted offers; source-bound sessions prevent duplicate or partial pending purchases without changing ordinary cart/Buy Now.
- Private notifications use server-only committed event producers, recipient-scoped reads and leased email delivery; read state is independent of business and delivery state.

- Legal acceptance is append-only in user_legal_consents keyed by Auth ID and document versions; email signup records it in an isolated Auth insert trigger, and authenticated Google completion uses an idempotent RPC with server timestamps so existing profile/role provisioning stays untouched.
- Legal document content lives in data/legalDocuments.js; canonical and legacy pages share the existing editorial InfoShell so legal updates do not require presentation changes.
- CookieConsent inside the Carbon Theme owns browser-scoped optional choices; optional analytics must read the current choice before loading or sending.
- Artwork discussions use the public discovery rules, private comment projections and server-side moderation. Comment sign-in returns only to the artwork context; protected account and commerce routes keep their existing consent flow.
- Merchant XML and Admin diagnostics share the explicit public artwork projection in lib/googleMerchant.js; select only verified schema columns so legacy mapper aliases cannot break either read.

- Display currency lives in CurrencyProvider (lib/currency.js) with one cached /api/exchange-rate; MXN stays the stored and charged currency, so USD is display-only and never reaches checkout, feed or stored prices.
- Local delivery eligibility and appointment validation share lib/localDelivery.js with Luxon calendar arithmetic; server callers supply their clock and persisted configuration so browser time and client classification cannot authorize a delivery.

- Local orders reuse orders/order_items and reserved_order_id; SQL owns creation and transitions, and complete_order_originals is shared with signed Stripe fulfillment to prevent partial sales and foreign-reservation overwrite.
- Delivery Calendar uses deterministic Google event IDs and leased revision fencing; order state is authoritative and sync/email failures cannot invalidate a committed reservation.

- The public announcement banner owns --jbu-announcement-height through ResizeObserver; fixed public headers consume that measured offset, while Admin previews never set it, so wrapping and late content cannot overlap navigation.

- Editorial sharing reuses ArtworkShare and singleton site_settings.social_sharing; public image routes use narrow anonymous reads, bounded allowlisted assets, IBM Plex and fixed contain layouts, while Admin writes require separate-role authorization and row readback.
- Production builds explicitly use Webpack to avoid the Turbopack Google-font resolver failure while preserving the existing IBM Plex font configuration and Carbon styling.

- Welcome promotion persistence uses guarded lib/promoStorage.js reads and writes; storage denial must never crash Home or turn a successful server claim into an error.

- Cookie consent reads share a browser-document-scoped temporary choice when persistence is denied; the latest explicit grant or refusal must govern every optional integration without leaking consent across SSR requests.

- Shared Carbon controls inherit the JBU purple action, focus, link and purple-tag tokens from app/globals.css; page modules own layout and surfaces only, so commerce behavior and theme contrast remain unchanged.

- Artist onboarding, visibility and ownership are SQL-owned: applications and approvals live in artist_applications, editorial identity in artist_profiles, money terms in artist_commerce, roles only in user_roles; public exposure is decided by artist_is_visible (approved and paid month in force) so an expired month hides the artist without deleting work, and artist field guards keep sale and ownership state writable only by Admin or server paths.

- Admin Product Studio uses studioPrints to match only active normalized Artwork Print specifications, even without a production master, and searches artworks independently of print setup; storefront eligibility and activation flags remain separate so draft preparation cannot enable sales.
- Personal account navigation has one shared destination per activity; purchase/favorite links select existing CollectionView panels, while profile keeps identity, preferences and XP without a second order history.
- Artist workspaces use separate authenticated server endpoints with explicit actor-owned artwork/product/session checks and a deny-by-default catalog operation allowlist; never relax global Admin endpoints to make a menu usable.
- Artist product drafts are saved through the service-only atomic ownership wrapper; draft-size preparation creates inactive, unavailable prints and never grants publication, fulfillment, global price-book or payment privileges.
- Account and public navigation obtain role flags from a verified user_roles read; profile fields and email addresses never authorize or advertise Admin access.

- Catalog disciplines use the shared artworkIdentity registry and explicit artwork_kind, independent of edition/print eligibility; query-aware navigation preserves /catalog and /prints, and catalog page modules own layout without global token changes.

- Version organization edits lineage through an Admin-verified service-only transaction; its isolated blocker checks actual original commitments, not manual catalog/sold labels or print orders. Conversion retains catalog status and prints, disables original sales, retires only unbound ownership/claim flags with private audit, repairs provenance/order/counters and invalidates print caches; commercial successor publication remains independent.

- Coverage-to-Studio handoff uses exact artwork/country parameters and persisted publication-price projections; shared border/preset helpers and explicit existing-session acknowledgment reduce manual work without replacing supplier validation or publishing archived works.

- Admin WallArtMockup renders exact prepared previews eagerly with explicit image bounds and visible retry errors; public StableSceneImage keeps its separate no-flicker transition behavior.

- Curation templates are separate Admin-verified snapshots, never public owner-space rows; public readers expose published configuration only, and editor copies discard template identity before authenticated private saves.
- Curation sharing exports real scene geometry and prepared print imagery at 1200x630 without editor controls; private room photos require explicit public-use consent, and pricing remains live in the existing checkout.

- Every feature must include a backend impact assessment, SQL and HTTP review, cache scope and invalidation, concurrency and duplicate-work safeguards, regression tests and measured before/after performance evidence. Record unavailable measurements and prioritize unrelated debt in the technical backlog. See docs/curation-on-demand.md.
- Curation matching is service-only. Keep generated offers out of listings, revalidate explicit purchase IDs, preserve artwork-specific previews and never grant manufacturing readiness from a commercial match.
