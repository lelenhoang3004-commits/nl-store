# N&L Store Responsive Audit

Date: 2026-11-30  
Scope: local frontend source and the deployed Cloudflare Pages frontend, read-only browser checks. No database or backend data was changed.

## Changes

- Reduced customer header overflow on narrow phones and watch-sized viewports; kept the main customer actions available.
- Fixed the admin login header's 160px minimum grid track and removed the unused sidebar on watch-sized login views.
- Added fluid sizing and text wrapping for the customer login/footer on very narrow screens.
- Reserved space between the home banner actions and its carousel controls at 160–200px.
- Added cache-busting stylesheet URLs for the changed customer and admin styles.
- Added `npm run test:responsive` using Playwright.

## Test results

| Check | Result |
| --- | --- |
| Playwright Chromium local: 15 customer/admin routes × 31 widths (160–3840 CSS px) | PASS, 465 viewport checks; no page-level horizontal overflow |
| Playwright Chromium deployed Pages: same routes and widths | PASS, 465 viewport checks; no page-level horizontal overflow |
| Portrait/landscape resize, including resize back to portrait | PASS |
| Playwright Edge: 5 routes × 6 viewport/orientation sizes | PASS, 30 checks; no page errors |
| Frontend Node tests | PASS, 11/11 |
| Frontend JavaScript syntax | PASS, 122 files |
| Backend tests | PASS, 107/107 |
| Backend lint | PASS |
| `npm audit` (root and backend) | PASS, 0 vulnerabilities reported |
| `git diff --check` | PASS |

The viewport test covers customer home, product list/detail routes, login, registration, forgot password, and guest attempts at protected customer pages. Admin login/forgot-password and guest attempts at dashboard/products/orders are included. Without a QA login, protected pages redirect to login; their authenticated data tables, dialogs, and actions were not rendered or verified.

## Screenshots

Chromium screenshots of the deployed customer home, customer login, and admin login are saved here at **200, 320, 390, 430, 768, 834, 1024, 1366, 1440, 1920, 2560, 3440, and 3840px**. Files are JPEGs to keep the report compact.

The production screenshot set contains anonymous routes only. The local screenshot run initially encountered expected cross-origin API restrictions from localhost; the final set was captured from the deployed Pages domain.

## Not verified

- The authenticated customer checkout, cart, order details, and admin dashboard/management screens need a QA session to test their populated layouts and interactions.
- Physical Android/iOS/Safari devices, Firefox, WebKit/Safari, touch target usability, 200%/400% browser zoom, and screen-reader behavior were not tested.
- Authenticated customer and admin pages need a QA session before their populated responsive layouts can be verified. Guest requests to these routes redirect to login, so the route checks do not count as a test of their data tables, forms, or dialogs.
- Firefox, WebKit/Safari, and physical mobile or smartwatch hardware were not available for this run.
