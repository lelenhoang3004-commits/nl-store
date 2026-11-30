# N&L Store system audit — 2026-11-30

## Executive status

The primary production incident is reproduced but not resolved. The product endpoints on Render return HTTP 500, so the admin product list cannot load and its image column remains empty. The image data has not been shown to be missing: a read-only query against the configured TiDB cluster found 7 non-deleted products, and the repository/service list queries in this checkout returned those products successfully.

The production failure cannot be attributed to a specific SQL/runtime exception without Render logs. The local repository is at `f43ed7d9f1026fd9a88efdc55ed696af9446621e`; `origin/main` points to the same SHA. The Cloudflare page responds with the current frontend asset version. The deployed Render commit/build SHA is unknown, so frontend/backend deployment mismatch remains a plausible but unverified cause.

## Verified findings

| ID | Severity | Finding | Evidence | Status |
|---|---|---|---|---|
| PROD-001 | P1 | Product APIs fail on production. | `GET /api/v1/products?page=1&limit=2`, card view, and `/products/1` each returned 500 `INTERNAL_SERVER_ERROR`. | Open; needs Render exception logs/deployed SHA. |
| PROD-002 | P1 | Product records and product-list SQL work against the configured TiDB database from this checkout. | Read-only schema inspection showed the expected product columns and 7 non-deleted products; `ProductRepository.findAll/countAll`, `ProductService.getProducts`, and `AdminProductService.listProducts` each succeeded. | Pass for current source + configured database; does not explain remote Render runtime. |
| PROD-003 | P2 | API health and category API do not expose this product failure. | `/health` returned 200 with database healthy; `/api/v1/categories` returned 200; product APIs still returned 500. | Verified. Health check is not sufficient proof that feature queries work. |
| UI-001 | P2 | The product screen presents a generic error and the screenshot shows repeated identical toasts. | User screenshot; `reload()` catches the list request and displays a generic message. | Symptom verified; exact source of duplicate notification is not proven. |
| ACCESS-001 | — | Admin list production behavior could not be checked without an authenticated QA session. | Anonymous `GET /api/v1/admin/products` correctly returned 401. | Blocked; 401 is expected and was not treated as a product API failure. |

## Checks run

- Backend automated tests: **107 passed, 0 failed** (`node --test backend/tests/*.test.js`).
- Responsive browser tests: **16 passed, 0 failed** (`npm run test:responsive`) against a local static server rooted at `frontend/`.
- JavaScript syntax: **340 files passed** (`node --check`).
- Dependency audit: **0 vulnerabilities** (`npm audit`).
- `git diff --check`: passed.
- Production API probes: health 200, categories 200, product list/card/detail 500, unauthenticated admin products 401.
- Database: read-only schema and product-list queries succeeded. No product/order/payment data was changed.

## Scope not yet verified

The requested full customer/admin browser walkthrough, authenticated CRUD, API-wide contract checks, QA write flows, payment sandbox, email/OTP/OAuth, upload persistence after restart, full database integrity, security/performance audit, and production responsive checks are **not verified**. Existing tests and source inspection do not prove these flows work in production. The follow-up hotfix work and current verification are tracked in [production-hotfix-2026-11-30.md](production-hotfix-2026-11-30.md).

## Required next evidence

To identify and fix PROD-001, inspect Render logs for the requests around 2026-11-30 19:21–19:28 Asia/Saigon and provide the exception type plus sanitized stack/message (omit tokens, SQL parameter values, and secrets). Also confirm the deployed Render commit SHA/build status. Do not send passwords, OTPs, API keys, or tokens. If authenticated admin behavior is to be tested, use a QA account/session in the browser or provide a safe QA access path; do not share its password in chat.
