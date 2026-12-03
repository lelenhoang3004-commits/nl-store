# Render + TiDB Cloud deployment

The Express backend runs as a Render Web Service. It reads Render's `PORT` automatically and connects to TiDB Cloud over the MySQL protocol using `mysql2` with TLS enabled.

> **Existing N&L Store database:** `n_l_shop` already contains project data. The first-time import and restore instructions below are for a genuinely new, empty database only. Do not run `schema.sql`, `seed.sql`, `restore_tidb_data.sql`, or the initial import flow against the current `n_l_shop` database. Keep its existing rows unchanged.

## Render Web Service

Use the repository root as the service root, `npm install` as the build command, and `npm start` as the start command. Render supplies `PORT`; do not set it to a fixed value. Set `NODE_ENV=production` and generate strong random values for `COOKIE_SECRET`, `JWT_ACCESS_SECRET`, and `JWT_REFRESH_SECRET`.

Add these database environment variables in Render from the TiDB Cloud connection dialog:

- `TIDB_HOST`: host name only, without protocol or port
- `TIDB_PORT`: usually `4000`
- `TIDB_DATABASE`: database name (for this project, `n_l_shop` if that is what you imported)
- `TIDB_USER`
- `TIDB_PASSWORD`
- `TIDB_ENABLE_SSL=true`

For TiDB Cloud Starter/Essential, Node.js trusts its public TLS certificate chain by default. For TiDB Cloud Dedicated, download the CA certificate when TiDB Cloud requires it, make the file available to the Render service (for example through a Render secret file), and set `TIDB_CA_PATH` to that mounted file path. Keep certificate verification enabled.

Alternatively, set `TIDB_DATABASE_URL` to the MySQL connection URL shown/constructed from TiDB Cloud. Do not commit credentials. If both individual `TIDB_*` values and a URL are set, the individual values take precedence.

## TiDB Cloud networking and schema

Allow the Render service's outbound addresses in the TiDB Cloud IP Access List. Render outbound IPs depend on the service plan and region; use the current outbound IP list shown for the Render service rather than opening the database to all addresses when avoidable.

For a genuinely new, empty TiDB database only, import a reviewed project schema before starting the service. Local SQL snapshots are ignored by Git and may contain personal data; they are not a safe seed source for the existing store. Review any MariaDB-only syntax or engine options if an import reports errors. TiDB Cloud is MySQL compatible, but it does not automatically receive migrations from the application.

### Additive schema repair

`database/repair_tidb_schema.sql` is generated from `n_l_shop.sql` and the baseline schema migrations. It only creates missing tables, adds missing columns/indexes/foreign keys, and reports admin roles; it does not import snapshot rows or delete/update existing values. The product review migration is deliberately kept separate because it also clears only the legacy derived rating/count cache after the new review tables are created. The repair runner refuses any database other than `n_l_shop` and requires either a verified backup or its zero-table/zero-byte empty-database guard.

### Product reviews release gate

`database/migrations/20261203_product_reviews.sql` creates the verified-purchase review and media tables, makes the legacy product rating average nullable, and resets only `products.rating_average` / `products.rating_count` (unverified cached summaries). It preserves product timestamps and all order, customer, product, and uploaded media content. This script must be reviewed and approved separately before production execution; do not run `db:repair` as a substitute. The backend health check requires both review tables and a nullable `products.rating_average`, so it stays unhealthy if only part of the migration was applied.

To let the local backend runner connect without sharing credentials, add the TiDB connection values to the ignored root `.env` file (`TIDB_HOST`, `TIDB_PORT`, `TIDB_DATABASE=n_l_shop`, `TIDB_USER`, `TIDB_PASSWORD`, `TIDB_ENABLE_SSL=true`) and allow the local machine's public IP in the cluster IP Access List. If the database contains data, create/verify an available backup or export first, set `TIDB_BACKUP_CONFIRMED=YES`, then run `npm --prefix backend run db:repair`. If (as verified for this instance) the database is genuinely empty, do not claim a backup: set `TIDB_EMPTY_DATABASE_CONFIRMED=YES`; the runner checks at execution that the target still has zero tables and zero bytes and aborts if not. The data runner also verifies that all dump tables still contain zero rows before allowing this empty-initialization path. Both runners stop on the first SQL error; additive schema DDL and `INSERT IGNORE` data imports can safely be rerun after reviewing the error.

The data restore is deliberately separate: `database/restore_tidb_data.sql` imports the original snapshot's users/admins, categories, products, orders, payment methods/transactions, and other included business rows using `INSERT IGNORE`. It never updates or deletes an existing row. It omits phone OTPs and old refresh-token/session values. The source dump contains personal account information and historical test/commerce data; review it before import. Restore it only after the schema script has completed. The `db:restore-data` runner has the same target/backup guard as the schema runner and checks that the schema exists.

In TiDB Cloud SQL Editor, select the `n_l_shop` cluster/database, open and run all statements in `repair_tidb_schema.sql` first (Windows/Linux: **Shift+Ctrl+Enter**). Inspect every error and the final four verification result sets; they should be empty. Then open and run all statements in `restore_tidb_data.sql` and review its account and row-count audit results. TiDB Cloud documents sequential execution of all statements with this shortcut ([SQL Editor instructions](https://docs.pingcap.com/tidbcloud/tidb-cloud-quickstart/?plan=essential)). Alternatively, after configuring the local `.env` and allowing the local IP, run `npm --prefix backend run db:repair` followed by `npm --prefix backend run db:restore-data` from the repository root. For verified empty initialization, set `TIDB_EMPTY_DATABASE_CONFIRMED=YES`; use `TIDB_BACKUP_CONFIRMED=YES` only when an actual backup/export has completed.

The `/health` endpoint checks required business tables as well as connectivity, so it reports `503` and lists missing tables until the schema is complete.

### Inventory and shipping release gate

The inventory ledger and shipping portal require the additive migrations `database/migrations/20261203_inventory_movements.sql` and `database/migrations/20261203_shipping_management.sql`. Review both scripts and obtain explicit owner approval plus a current restorable backup before applying either one to the production `n_l_shop` database. The inventory migration creates an empty movement ledger and deliberately does not invent history for existing stock. The shipping migration adds the `SHIPPER` role and empty shipment, event, profile, and COD tables; it does not change existing orders, payment statuses, or stock balances. Do not run `schema.sql`, `seed.sql`, `repair_tidb_schema.sql`, or a restore dump as a substitute.

The backend health check requires the new inventory and shipping tables, so the Render backend must not be released before the approved migrations have completed and their tables have been verified. After approval and migration verification, release the backend with `[CF-Pages-Skip]` so Pages stays on its compatible frontend, wait for Render `/health` to return 200, then release the frontend with `[skip render]`. Confirm the final Pages build, API health, and read-only catalog access before considering the release complete. Never use a production order or stock adjustment as a deployment smoke test.

## Compatible frontend/backend release and optional checkout idempotency

The checkout idempotency table remains deliberately disabled unless `CHECKOUT_IDEMPOTENCY_ENABLED=true` is set in the backend environment. With the flag unset, the backend does not require that table in `/health` and still accepts older checkout requests without an `Idempotency-Key`. The current frontend's key is used only as an order-attempt correlation ID: the backend derives a deterministic `orders.order_code` from the authenticated customer and key, stores the key and request hash in the existing `payment_transactions.metadata` JSON column, and exposes an authenticated exact-attempt lookup. This requires the existing unique `orders.order_code` index and payment transaction metadata column, but no new table, migration, or schema change.

When a checkout response is lost, the frontend performs a bounded set of GET lookups for that exact authenticated attempt. It never resends the checkout POST. If an order is found, its saved payment guide and pending status are returned; if not, checkout stays blocked because an empty lookup cannot prove an in-flight transaction has finished. Older unknown attempts created before this correlation metadata existed cannot be matched safely. This fallback prevents duplicate POSTs that reuse the same attempt key, including same-browser tabs that share local storage; it is not a global idempotency guarantee for separate browsers/devices that generate different keys.

For the current release, keep `CHECKOUT_IDEMPOTENCY_ENABLED` unset. The migration file uses only `CREATE TABLE IF NOT EXISTS` and does not modify existing rows, but no live TiDB execution or restore test has verified it. Do not run it as part of this release unless the existing provider backup is confirmed and the target schema/index can be checked. Do not run `schema.sql`, `seed.sql`, or a restore dump for this change.

To release without a frontend/backend mismatch while automatic deployments are enabled, use two normal fast-forward pushes:

1. Confirm Render `/health` and the current Pages deployment, then record the current Pages commit ID. Never reset, drop, truncate, seed, or restore `n_l_shop` for this release.
2. Commit and push the backend change with `[CF-Pages-Skip]` at the start of its message. Render deploys the new backward-compatible API while Pages keeps its current frontend. The backend accepts older clients without the header and supports exact recovery for keyed requests.
3. Wait for `https://nl-store.onrender.com/health` to return `200` with a healthy database, then make a read-only catalog request. Do not submit a production order for a smoke test.
4. Commit and push the frontend change with `[skip render]` at the start of its message. Cloudflare Pages deploys the new cache-busted frontend while Render keeps the already-verified backend.
5. Verify the latest Pages production deployment points to the frontend commit, fetch its cache-busted HTML and modules, and repeat read-only health/catalog checks. Confirm local `main` and `origin/main` match. Keep `CHECKOUT_IDEMPOTENCY_ENABLED` unset and do not apply its migration.

The idempotency feature can be enabled only as a later, separate change: verify a current TiDB Cloud backup, apply the additive migration, confirm the table and unique actor/key index exist, then set `CHECKOUT_IDEMPOTENCY_ENABLED=true` and deploy the backend. If any check is uncertain, keep the flag off. No QA service is required for the currently approved student-project scope.

## Frontend and authentication

The browser frontend must call the Render API URL in `frontend/assets/js/app-config.js`. The frontend's deployed origin must be listed in `CLIENT_ORIGINS` (comma-separated, no trailing slash) and set as `PUBLIC_FRONTEND_ORIGIN`. Keep `PUBLIC_BACKEND_ORIGIN` set to the Render service URL if OAuth is used, and register these exact callback URLs with Google/Facebook:

- `https://<render-service>.onrender.com/api/v1/auth/google/callback`
- `https://<render-service>.onrender.com/api/v1/auth/facebook/callback`

Set the matching `GOOGLE_CALLBACK_URL` / `FACEBOOK_CALLBACK_URL` in Render. After deployment, check `https://<render-service>.onrender.com/health`; it should return HTTP 200 and report a healthy database connection.
