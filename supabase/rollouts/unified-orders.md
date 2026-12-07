# Unified orders and manual sales — test branch

This change has not been applied to the live Supabase project. The Cloudflare
preview keeps its existing production write/Edge Function guards. The explicit
`/admin/admin?orders-demo=1&page=orders` preview URL uses synthetic browser-local
data; it needs no real admin login and never creates real orders or sends messages.
Its reset button clears only the demo's localStorage key. The demo SDK is injected
only into Cloudflare preview builds and is excluded from production builds.

Actual PostgreSQL migration/RLS/stock/pricing/idempotency and mail behavior are
verified independently using PGlite and dummy Vault/pg_net/provider adapters:

```
npm ci
npm ci --prefix tests
node tests/unified-orders-db.mjs
node tests/unified-orders-mail.mjs
npm run build:cloudflare:test
VH_TEST_BUILT=1 node tests/unified-orders-browser.mjs
VH_TEST_BUILT=1 node tests/unified-orders-preview.cjs
```

Browser tests need Playwright Chromium or system Chromium. Other tests for cart,
direct orders, capsules, admin mobile and the mail pipeline continue to apply.

## Data model and compatibility

Every new checkout (one item, multiple items, capsule) creates one `orders` row,
with `product_id = NULL`, and one immutable `order_items` name/price snapshot per
product. Capsule total may be below the regular item subtotal. Header amount is
the payable amount; do not recompute capsule revenue from item subtotals.

The public RPC signature/`order_ids` response remains compatible, now returning
one ID plus `order_number`. Public source is always `website`; registered public
checkouts use the authenticated buyer ID. The admin-only RPC validates `is_admin`,
chooses website/Shafa/Instagram, permits no email, and never assigns the admin as
the buyer's account owner. Manual buyer emails are opt-in, covering confirmation
and future status emails. Internal Telegram alerts are retained once per public
checkout and suppressed for manual entry to avoid repeating an external sale.
The Telegram handler reads all parent order_items, with a legacy single-product
fallback, so grouped public checkouts contain every item in one post. Existing
claim-based deduplication and webhook-secret authentication are preserved.

Inventory locks are ordered, every line reserves atomically, and failure rolls
back header/items/reservations/queued events. Retry keys belong to the admin,
reject payload changes, and survive header deletion to prevent resurrection.
Status changes apply to all lines; cancellations release stock when no other
active order owns it. Deleting a fulfilled order never puts sold clothes back on
sale. Legacy single-product orders still render as one parcel and synchronize
through the same inventory path. Photos remain in order details.

Anonymous table insertion/guest-wide order reads are removed: checkout uses the
validated RPC. Authenticated buyers can read lines only through their own parent;
admin access stays protected by existing admin RLS. Private request records and
internal functions are not accessible through the public API.

## Future production rollout (requires separate publication instruction)

1. Capture current Edge Function bundles privately. The migration atomically
   stores pre-change order/item/history/product data and original function,
   trigger, policy and grant definitions in an inaccessible, RLS-protected
   vh_private.unified_orders_rollout_backup table. Never export/log its trigger
   payloads: they may contain webhook credentials.
2. Run the actual migration in a rolled-back transaction against the hosted
   schema, with short lock/statement timeouts and assertions that legacy orders
   and products remain unchanged. Check anon RLS and non-admin RPC rejection,
   without inserting orders. Accepted-order/notification paths use isolated
   PGlite/provider fixtures. After commit, verify PostgREST schema/ACL rejection
   and unauthenticated Edge Function probes, never real customer messages.
3. Deploy the updated shared email handler (`resend-email` and its legacy alias
   where used), plus `telegram-order-notify`. The email handler tolerates legacy
   headers and checks notification opt-out at delivery, including queued events.
4. Apply `20261205134124_unified_orders_and_manual_sales.sql` transactionally. It
   preserves mail webhook disabled/enabled state and existing credentials inside
   PostgreSQL. It aborts if an unexpected existing webhook WHEN clause needs review.
5. Publish frontend only after SQL and handlers pass isolated smoke checks.
   A frontend rollback must retain the grouped public checkout RPC and generalized
   stock handlers: old clients accept the one-element order_ids response. Never
   drop new columns/items or split accepted orders to roll back presentation.

Historical live orders #44/#45 are intentionally untouched. There is no reliable
checkout group ID on legacy individual rows. Do not infer groups from names,
phones or timestamps. Their explicit reconciliation must be a separate backed-up,
reviewed transaction preserving number references, status/TTN and histories and
suppressing repeat notifications. This branch fixes grouping for new checkouts;
it does not claim to merge those historical orders.
