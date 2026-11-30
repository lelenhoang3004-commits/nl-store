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
