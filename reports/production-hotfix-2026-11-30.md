# Production hotfix — database pool and session isolation

Date: 2026-11-30. Repository branch: `main`. Starting SHA: `f43ed7d9f1026fd9a88efdc55ed696af9446621e`.

## Root cause analysis

| ID | Priority | Finding | Evidence / status |
|---|---|---|---|
| HOTFIX-001 | P0 | `DatabaseClient` scheduled a reconnect after health/acquisition failures. `reconnect()` called `closePool()`, which ran `pool.end()` on the process-wide shared pool before setting `this.pool = null`. Concurrent repository requests could therefore reach a pool already ending and fail with `Pool is closed`. `BaseRepository` keeps the `databaseClient` object and resolves the current pool per query; the demonstrated defect is closing the shared pool during normal request handling, not a stale pool reference retained by repositories. | Render stack points from `ProductVariantRepository.createSchema()` to `this.client.getPool().execute()`. Source has no other production `pool.end()` path besides `closePool()` and graceful shutdown. The log excerpt does not include the health-check event that started reconnect, so the triggering health/acquire failure is inferred from the only non-shutdown pool-close path. |
| HOTFIX-002 | P1 | Variant, cart, newsletter, notification, and wishlist repositories ran `ensureSchema()` from request methods. The product GET reached `CREATE TABLE` after the product SELECT succeeded. | Confirmed by stack and source. Schema setup now runs sequentially before the server accepts requests; normal repository operations no longer call it. |
| HOTFIX-003 | P1 | Customer and admin refresh shared one cookie name. Refresh accepted only that cookie, and the admin refresh client did not send an audience. A refresh could issue a CUSTOMER access token to the admin app; logs then show repeated `ROLE_FORBIDDEN` on admin-only routes. | Render logs: refresh 200 followed by `ROLE_FORBIDDEN` for `/admin/sidebar-counts` and repeated `/admin/notifications`; customer `/notifications` requests also appear. Refresh cookies and audience checks are now separated by role. |
| HOTFIX-004 | P1 | Production CORS rejected requests whose referer was the deployed Pages site. The original CORS error log omitted the actual `Origin`, so the exact header cannot be recovered retrospectively. | CORS errors are logged alongside browser requests referred from `https://nl-store.pages.dev`. Production CORS now normalizes explicit URLs, always allows this exact deployed origin, filters loopback origins, and does not allow arbitrary Pages previews. Future rejected origins are logged without credentials. |
| HOTFIX-005 | P2 | A cart add returned 422, but the historical log did not capture validation fields and the client displayed the generic English response. | Exact historical invalid field cannot be established from this log. Validation field/code metadata is now logged without payload values, and the customer UI maps returned validation details to Vietnamese messages. |
| HOTFIX-006 | P2 | Admin notification/sidebar polling continued after 403, and duplicate identical toasts could stack. | Polling now stops for absent tokens and 401/403; identical active toasts are deduplicated. Automatic retries are limited to GET; 403/422 and canceled requests are not retried. |

## Changes made

- Removed automatic shared-pool teardown/recreation from health and acquisition failures. mysql2 pool stays shared and can create replacement connections as requests arrive. `pool.end()` remains an explicit shutdown action. Timed-out late connection acquisitions are released.
- Removed the second independent `mysql.createPool()` in `backend/config/database.js`; the compatibility export now references the application singleton.
- Added ordered schema initialization before listening. Removed request-time `ensureSchema()` calls from product variants, cart, newsletter, notifications, and wishlist repositories.
- Separated admin/customer refresh cookies and declared `X-Auth-Audience` in CORS. Refresh and logout validate audience against the database user role; an old shared cookie cannot silently switch the client role or revoke the other audience's session. Admin refresh flows share a single in-flight refresh request.
- Normalized CORS origins and retained exact storefront/custom origins; local loopback and wildcard preview origins are excluded in production.
- Added safe validation-field logging, Vietnamese cart validation messages, retry-method policy, polling stop behavior, and active-toast deduplication.

## Verification

- Full automated suite: **139 passed, 0 failed** (backend and frontend tests, including 16 responsive checks).
- JavaScript syntax: **348 files passed**.
- `npm audit`: **0 vulnerabilities**.
- `git diff --check`: passed.
- Read-only schema inspection against the configured TiDB database found all columns needed by the startup schema initializers.
- Read-only repository/service integration against TiDB: public card list and admin service list each returned 2 of 7 products.
- Local HTTP API integration against the configured TiDB database: health and public product list returned 200 with product thumbnails; card/detail routes were also exercised. Anonymous admin products returned the expected 401.
- No production inserts, updates, deletes, order operations, or payment operations were run by this hotfix verification.

## Limits and deployment state

- No QA database credentials or authenticated QA browser session are available here, so write-path integration (CRUD, cart mutation, checkout), customer/admin real-tab testing, and authenticated admin list verification remain unrun.
- Render logs do not include the failing cart payload or exact CORS Origin header; new safe diagnostics address future occurrences.
- Hotfix source was committed and pushed to `origin/main` as `9169a3e87506c4186ef436ebf02e22e6922c1e0a` (`fix: harden database pool and production sessions`). The local `HEAD` and remote `main` matched at verification time.
- Post-push production probes passed: `/health` returned 200 with database pool healthy; public list, card list, and product detail returned 200, and the card response included a non-empty `thumbnailUrl`; anonymous admin products returned the expected 401. The deployed storefront returned 200.
- The public runtime does not expose a Render build SHA, and no Render dashboard session/API credential is available, so the actual Render deployed commit SHA could not be independently confirmed. The successful live API probes show the service is healthy, but do not prove which build SHA Render is running.
- No `lint` script is defined in `package.json`.

