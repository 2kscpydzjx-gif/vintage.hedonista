# Admin product navigation and filters

Implemented in `codex/unified-manual-orders`; production data/schema are unchanged.

The admin menu retains native links and modifier clicks, while a plain click
changes sections in the same document. A later constructor wrapper no longer
replaces the link handler or drops navigation options. Sections collapse before
paint. Initial shell visibility waits for required data and the requested editor;
a small head style prevents shell grid styles from overriding the hidden state.
Independent bootstrap reads (including six capsule reads) run concurrently.
Failed required startup reads keep a retry screen rather than expose an empty form.

Product search matches all entered tokens, regardless of order, against name,
brand, full ID, slug, category/subcategory, size, season, color and material.
The desktop toolbar has one row: search, grouped categories/subcategories, status,
and an additional-filters disclosure. Size (including a specific saved size),
measurement presence and season combine independently inside that disclosure.
Blank/null/whitespace and common size placeholders are missing, while `One Size`
remains valid. Measurement presence follows the shared legacy/structured renderer
(including zero and the showLegacy flag). A small disclosure count shows active
additional filters; reset is inside the panel. There are no duplicate status
buttons or a separate season control in the toolbar. A size column and result
count expose current results. Search/filter inputs do not mark products as edited.

Editing is a real link to `?page=productForm&productId=…`. Normal clicks reuse the
current document; browser context-menu and modifier-click actions retain their
normal behavior. Explicit product IDs win over saved editor state. A missing ID
returns to the product list, never silently opens a different product. Editor
selection and list state live in sessionStorage per tab, not shared localStorage.

Search/filters and list scroll survive editing, list refetch after saving, browser
Back and refresh. History entries keep their own list snapshot and their actual
URL. Scrolling saves after a short idle period, rather than writing History and
storage every animation frame; leaving/reloading captures the latest position.
An independently opened tab retains its own list context; the original list is
not moved or reset by editing elsewhere.

`tests/admin-products-ux.cjs` exercises delayed initial reads/visible frames,
menu navigation without a reload, inventory/missing-size/token/ID combinations,
refetch/reload/history context, native link/default modifier behavior and separate
editor tabs, invalid deep links, and mobile bounds. Auth/data are fixture-only.
Native links are checked by their href/default modifier behavior; separate tabs
are opened through Playwright so their first navigation is instrumented. This
avoids mixing a native popup's uninstrumented initial auth redirect with fake auth.

Existing admin-mobile, product-measurements and grouped-order browser regressions
remain part of validation. No real product, order or notification is created by
these checks. The Cloudflare preview keeps its production write guard.
