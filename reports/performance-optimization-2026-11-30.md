# N&L Store performance optimization — 2026-11-30

## Scope

- Optimized the customer catalog loading path with a public-only memory/localStorage cache, stale-while-revalidate behavior, request deduplication, and retry UI. Authenticated/private API requests are excluded from persistent caching.
- Product cards now request the compact card projection and render before categories finish loading. Product pages retain the backend as the source of truth.
- Added optimistic cart feedback and removed redundant cart refreshes after successful cart writes. Buy Now navigates from the card data without waiting for a duplicate product fetch. Checkout still validates current price and stock with the backend before enabling order submission.
- Reduced repeat notification reads during header rerenders and reserved header/main layout space to prevent layout shifts.
- Generated local WebP derivatives for public product images, logo, hero slides, and chatbot avatar. Original source images and payment QR codes were preserved. Added long-lived cache headers for these versioned static assets.
- No backend production source, database schema, or production records were changed. No production order/payment/cart mutations were made.

## Measurements

Measurements were taken against the production public API and in a local browser using the same frontend code. Browser/API timing varies with network and edge-cache conditions.

| Metric | Before | After (local browser) |
| --- | ---: | ---: |
| First product cards visible | 2,064 ms median (3 production-page runs) | 1,137 ms uncached; 253 ms with cached catalog |
| Largest Contentful Paint | 1,956 ms median (3 production-page runs) | 1,056 ms uncached; 216 ms on cached reload |
| Cumulative Layout Shift | about 0.166 | 0.0005 desktop; 0.0002 mobile |
| 7 product source images | 13.87 MB total PNG | 824,548 bytes for thumb+medium WebP derivatives (94.1% smaller) |
| Logo/chatbot/3 hero source images | 8.62 MB total | 173,680 bytes WebP (98.0% smaller) |

The first four product thumbnails loaded by the test browser totaled 106,550 bytes. Local-browser values are not equivalent to a post-deployment production CDN measurement.

## Verification

- Backend tests: 122 passed, 0 failed.
- Frontend tests: 23 passed, 0 failed, including supported responsive viewports.
- Backend lint and `git diff --check`: passed.
- Browser checks covered product rendering, image URLs, cached and stale catalog rendering, cart optimistic state, Buy Now navigation, checkout validation gating, and notification request deduplication. Cart/checkout integration behavior was exercised with mocked writes; no production customer data was changed.
- Product APIs and database query plans were inspected read-only. The catalog currently contains only seven active products, so no database index/schema change was justified by available evidence.
- Post-push production verification: customer page, derivative map, sample WebP asset, and public card API all returned HTTP 200. The map contained seven image mappings; a Chrome session loaded the first five visible product images as WebP with no failed requests. The response included a one-year immutable cache policy.

## Limits

- Local browser timing used the production API from a local frontend origin. It is useful for comparing the code paths but does not prove post-deployment Pages/CDN timing.
- The database has a small active catalog; query-plan findings do not establish performance at larger production scale.
- Production admin listing could not be verified with an authenticated admin session, and no customer checkout/order was submitted.
- No backend source changed, so this change does not require a backend redeploy.

## Final cart and checkout pass

- Add-to-cart now changes only the cart badge and the clicked button while the required `POST /cart/items` runs. It does not rebuild the header or page, does not fetch cart/products/profile again for a single add, keeps other product cards usable, and only shows success after the API acknowledges. Failed writes roll back the optimistic count; overlapping adds are reconciled with one cart read after the burst.
- Cart checkout renders from the in-memory cart snapshot and verifies it in the background. The form remains editable; order submission stays disabled until the backend confirms current cart/prices. Verification failure preserves entered fields and offers retry. Buy Now uses its card/product selection to render checkout before the product-detail verification finishes, then enables submission only after price/stock validation.
- Logout, failed session restoration/refresh, guest transition, and cross-tab account sync clear pending checkout data in session storage. Public catalog cache remains limited to anonymous product/category GETs.
- Added browser regression coverage for optimistic response under 200 ms, rollback/no false success, a delayed backend acknowledgment, no redundant cart reload, Buy Now request count and verification gate, checkout input preservation/retry, and logout cleanup.

## Production timing before the final cart pass

This snapshot was measured on the previously deployed frontend, before commit `25e3550`, using Chrome at `https://nl-store.pages.dev/`. Three fresh browser-storage runs were made; API request durations are browser-observed end-to-end request times, not isolated Render or TiDB processing times.

| Operation | Production observation before final pass |
| --- | ---: |
| First product card and its image visible | 2,118–2,317 ms; median 2,224 ms (3 fresh desktop browser contexts) |
| Product card-list API | 710–855 ms; median 819 ms (3 runs) |
| Category API | 1,003–1,031 ms; median 1,003 ms (3 runs; runs are network-variable) |
| Warm browser reload with catalog cache | 1,170 ms to first card image; the product-list API was served from cache, while one category request still occurred |
| First card and image on 390 px viewport | 2,352 ms (one fresh browser context) |

Production page LCP was 1,680–1,808 ms across those three desktop runs (median 1,780 ms); CLS was 0.00023–0.00043. INP was not reported because no eligible real-user interaction sample was collected in those page-load runs. The first card thumbnail transferred about 21 KB in the first desktop run.

Cart writes were not sent to production. Browser QA used a mocked delayed `POST /cart/items`: UI badge update was below 200 ms, acknowledgement was delayed about 800 ms, and exactly one POST occurred with no follow-up cart GET for a single add. Buy Now form appeared within 150 ms in local browser QA; the mocked product verification took about 450 ms, and order submission stayed disabled until verification completed. These are interaction-control QA results, not production backend-write timings.

## Hosting and database evidence

- Production product/category API calls currently take roughly 0.7–1.0 seconds end to end. This alone does not separate Render startup/processing/network from TiDB time. No authenticated QA identity or isolated QA database was available, so cart-write SQL count, connection acquisition, N+1 behavior under cart mutation, and order-write latency were not measured. No backend optimization was made without that evidence.
- Render Free services spin down after 15 minutes without inbound traffic and can take about one minute to wake. This cannot be removed by frontend code; periodic keep-alive traffic was not added. See [Render free instance limits](https://render.com/docs/free).
- No production database writes, DDL, data resets, or real checkout submissions were performed. The existing shared connection-pool configuration was not changed.

## Credential review and safe rotation

- `.env` and nested backend/frontend environment files are ignored by Git; no environment file is tracked in the current tree or Git history. A filename-only scan of current/history content found no private-key marker, credential-bearing MySQL URL, or literal `TIDB_PASSWORD` assignment. No credential value was copied into this report. This cannot erase the previously exposed value from tool history; treat that credential as compromised and rotate it.
- Do not put the new credential in chat or commit it. In TiDB Cloud, create a separate application SQL user with only the access the app needs (avoid the root account); the TiDB Cloud SQL Users page supports password creation and role grants where available. See [Manage database users and roles](https://docs.pingcap.com/tidbcloud/configure-sql-users/).
- Backend configuration reads database URL variables in this order: `TIDB_DATABASE_URL`, `TIDB_URL`, `MYSQL_URL`, `DATABASE_URL`, `MYSQL_PUBLIC_URL`; separate `TIDB_PASSWORD`/`DB_PASSWORD` fields take precedence over a password embedded in a URL. Update the key already used by this deployment in the local ignored `.env`, and do not add a higher-priority stale URL that would override it.
- For production, open the `nl-store` service in Render Dashboard → **Environment**, update the same active database variable(s), then choose **Save, rebuild, and deploy** or **Save and deploy**. Render documents this environment-variable workflow at [Environment Variables and Secrets](https://render.com/docs/configure-environment-variables). Do not send the value to chat.
- Safer rotation sequence: create the new SQL user first; update local `.env`; validate a local `/health` response and a read-only product request; update the Render environment; deploy; confirm `https://nl-store.onrender.com/health` reports database `ok` and verify read-only production requests; only then revoke the old database credential. Revoke the exposed credential as soon as the new credential is verified. No credential change was made here.

## Final production verification after commit `25e3550`

Cloudflare Pages served the new `customer-layout.js` importing `cart-badge.js`; both modules returned HTTP 200. Production customer page, product image derivatives, product APIs, and `/health` were checked after push. The health endpoint returned HTTP 200 with service and database healthy (931 ms end to end).

| Metric | Before final pass | After final pass |
| --- | ---: | ---: |
| First product card and image, 3 fresh desktop browser contexts | median 2,224 ms | median 1,838 ms (1,793–1,899 ms) |
| Product card-list API, 3 runs | median 819 ms | median 701 ms (668–704 ms) |
| Warm reload to first card image | 1,170 ms | 703 ms; no product-list API request |
| Mobile fresh browser to first card image | 2,352 ms (one run) | 1,707 ms (one run) |
| Desktop LCP, 3 fresh browser contexts | median 1,780 ms | median 1,452 ms (1,356–1,608 ms) |
| Desktop CLS | 0.00023–0.00043 | 0.00024–0.00038 |

These are measured production observations, but the before/after API and page timing differences also include Render and edge/network variability; the final cart-only patch is not the sole cause of homepage timing differences. In the three fresh production browser runs, the product list and category list generated two GET requests; the warm reload made one category request and reused the product response. The card API returned 2,766 decoded JSON bytes with Brotli; category JSON was 2,207 bytes. The first product thumbnail was about 21 KB. The single Buy Now validation request returned 1,374 decoded bytes.

Production-page interaction checks ran with a synthetic QA session. The cart write endpoint was intercepted, so the site did not change production data:

| Action | Measured result | Requests |
| --- | --- | --- |
| Add to cart UI update | 1.7 ms from click to badge mutation; only the badge changed in the header | One mocked `POST /cart/items`; no cart GET |
| Add acknowledgement | 813 ms through the delayed mock (800 ms configured delay); button remains pending until response | Mocked, not a production backend timing |
| Buy Now to checkout form | 181 ms; product name and checkout form rendered immediately | One real production `GET /products/10` for validation |
| Buy Now verification | 699 ms API request; 828 ms from click to enabled submit | No cart/add/order write |
| Add-to-cart click Event Timing | 64 ms for the sampled click under the synthetic QA session | One interaction sample, not real-user p75 INP |

Chrome on the 390 px viewport loaded the first six product images as WebP, with no page errors or failed requests. The responsive browser suite passed on supported widths. No authenticated QA identity or QA database was available, so actual customer cart-write acknowledgment and order creation remain intentionally unmeasured on production.

Final checks for this pass: backend 122/122 tests; frontend 29/29 tests; backend lint passed; `npm audit` found 0 vulnerabilities in root and backend; `git diff --check` passed. No backend source changed; no Render deploy was needed.
