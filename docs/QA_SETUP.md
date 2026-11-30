# N&L Store QA setup

This guide creates an isolated QA target. No QA endpoint or QA credentials are currently configured in this workspace, so the scripts below have not been run against TiDB.

## 1. Create or identify the QA cluster

1. In TiDB Cloud, inspect the existing projects and clusters first. Reuse a cluster only if its endpoint and SQL grants are dedicated to QA.
2. If no safe QA cluster exists, create a separate TiDB Cloud cluster for the coursework. Do not use the production cluster or production SQL user. The QA account must have no grants on production databases.
3. In that cluster's SQL Editor, create the QA database:

   ```sql
   CREATE DATABASE IF NOT EXISTS `n_l_shop_qa`
     CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;
   ```

4. Create a migration SQL user and a runtime SQL user for this cluster. If SQL user management is available, run the following from a privileged SQL session after replacing both password placeholders with unique random passwords. Do not save the real values in this repository:

   ```sql
   CREATE USER 'nl_qa_migrator'@'%' IDENTIFIED BY '<unique-migration-password>';
   GRANT ALL PRIVILEGES ON `n_l_shop_qa`.* TO 'nl_qa_migrator'@'%';

   CREATE USER 'nl_qa_app'@'%' IDENTIFIED BY '<unique-runtime-password>';
   GRANT SELECT, INSERT, UPDATE, DELETE ON `n_l_shop_qa`.* TO 'nl_qa_app'@'%';

   SHOW GRANTS FOR 'nl_qa_migrator'@'%';
   SHOW GRANTS FOR 'nl_qa_app'@'%';
   ```

   If the TiDB Cloud SQL Users page is used instead, create users without built-in/custom roles that grant access outside this QA schema, then assign the schema-scoped grants in SQL and verify them with `SHOW GRANTS`. Do not use a global `Database Admin` role for either user. The migration runner accepts only direct grants scoped to `n_l_shop_qa.*` plus global `USAGE`; it rejects roles and grants to other schemas.
5. Restrict the cluster network allowlist to QA/test sources. Use the endpoint and port shown by TiDB Cloud. Enable TLS and certificate verification.

TiDB Cloud documents [creating databases](https://docs.pingcap.com/tidbcloud/sql-statement-create-database/), [SQL users and roles](https://docs.pingcap.com/tidbcloud/configure-sql-users/), and [TLS connections](https://docs.pingcap.com/tidbcloud/secure-connections-to-serverless-clusters/).

## 2. Set QA connection values in a local PowerShell session

Use the migration SQL user for schema changes. Enter its password from a local secret manager without putting it in chat, source control, or a command-history literal. Set the non-secret values from the TiDB Cloud console:

```powershell
$env:TIDB_HOST = '<QA endpoint from TiDB Cloud>'
$env:TIDB_PORT = '<QA port from TiDB Cloud>'
$env:TIDB_DATABASE = 'n_l_shop_qa'
$env:TIDB_USER = '<QA migration SQL user>'
$env:TIDB_ENABLE_SSL = 'true'

# Prompt without echoing the password or placing it in command history.
$qaDbSecurePassword = Read-Host 'QA database password' -AsSecureString
$qaDbPasswordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($qaDbSecurePassword)
try {
  $env:TIDB_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($qaDbPasswordPointer)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($qaDbPasswordPointer)
  Remove-Variable qaDbSecurePassword, qaDbPasswordPointer
}

# These confirmations must match the values you verified in the TiDB Cloud console.
$env:NLSTORE_QA_HOST_CONFIRMED = $env:TIDB_HOST
$env:NLSTORE_QA_PORT_CONFIRMED = $env:TIDB_PORT
$env:NLSTORE_QA_DATABASE_CONFIRMED = $env:TIDB_DATABASE
$env:NLSTORE_QA_USER_CONFIRMED = $env:TIDB_USER
$env:NLSTORE_QA_ACCESS_CONFIRMED = 'SCHEMA_ONLY'
$env:NLSTORE_QA_CLUSTER_ISOLATED = 'YES'
```

The QA scripts now reject local endpoints, production database names, root users, disabled/unverified TLS, confirmation mismatches, global or cross-schema grants, and role grants they cannot prove are limited to the QA schema. They verify `DATABASE()`, `CURRENT_USER()`, and `SHOW GRANTS` before any DDL.

## 3. Create the schema without importing user data

The QA schema runner uses the reviewed additive `database/repair_tidb_schema.sql` as its source and changes its hardcoded `USE n_l_shop` target to the explicitly confirmed QA database. It does not read `database/restore_tidb_data.sql` and rejects destructive or row-writing statements.

For a brand-new empty QA database:

```powershell
$env:NLSTORE_QA_SCHEMA_CONFIRMED = 'YES'
$env:NLSTORE_QA_EMPTY_DATABASE_CONFIRMED = 'YES'
npm --prefix backend run db:repair-schema:qa
```

For an existing QA schema, do not reset it. Verify a TiDB Cloud QA backup first, then replace the empty-database confirmation with:

```powershell
$env:NLSTORE_QA_SCHEMA_BACKUP_CONFIRMED = 'YES'
```

The repair is additive. TiDB DDL can partially commit if a statement fails; the runner reports the statement number and does not claim a transaction rollback. Inspect QA before retrying.

Apply the checkout idempotency migration after the baseline:

```powershell
$env:CHECKOUT_IDEMPOTENCY_QA_CONFIRMED = 'YES'
npm --prefix backend run db:migrate-checkout-idempotency:qa
```

The migration is additive and verifies the unique actor/key index and required columns. Do not run either QA command until the host, database, SQL user, schema-scoped grants, TLS, and cluster isolation have been verified in the console.

## 4. Run the application against QA

1. Before publishing a QA branch, open the current production Pages project and go to **Settings → Builds & deployments → Branch control**. Temporarily disable Preview deployments or restrict them so branch `qa` cannot deploy there. The current production frontend has a checked-in production API default; an unconfigured Pages Preview would call production.
2. Publish the reviewed local commits on a normal `qa` branch (do not push to `main`). From the repository root, if no local `qa` branch exists: `git switch -c qa` then `git push -u origin qa`. This does not rewrite history. Confirm the production Pages project still has no deployment for `qa`.
3. In Render, create a separate Web Service from the same GitHub repository and select branch `qa`. Use the repository root, build command `npm install`, and start command `npm start`. Do not fork production environment values into the QA service.
4. Configure the QA service with `NODE_ENV=production`, a new set of `COOKIE_SECRET`, `JWT_ACCESS_SECRET`, and `JWT_REFRESH_SECRET`, the QA-only TiDB values, and `CLIENT_ORIGINS`/`PUBLIC_FRONTEND_ORIGIN` for the QA Pages project's domain. Set `PUBLIC_BACKEND_ORIGIN` to the QA Render URL. If Google OAuth is tested, use a separate QA OAuth client and set `GOOGLE_CALLBACK_URL=https://<qa-render-service>.onrender.com/api/v1/auth/google/callback`; register that exact redirect with Google. Keep email/SMS and payment providers in their sandbox/test modes. Set `R2_BUCKET_NAME` and `R2_PUBLIC_URL` to a separate QA bucket. Store secrets in Render's Environment page, never in Git.
5. In Cloudflare Pages, create a **separate QA Pages project** connected to the same repository and select branch `qa`. Set root directory to `frontend`, build command to `node scripts/configure-pages-api.mjs`, and output directory to `.`. Set `PUBLIC_API_BASE_URL=https://<qa-render-service>.onrender.com/api/v1` in both Production and Preview environments of this QA-only project. Its production and preview deployments then use QA; the build guard rejects the real production API on non-`main` branches. Keep the existing production Pages project and its build settings unchanged.
6. Set the exact QA Pages project origin in QA Render `CLIENT_ORIGINS` and `PUBLIC_FRONTEND_ORIGIN`. Verify the served page's `FASHION_API_BASE_URL` points to the QA Render service before logging in or submitting data.
7. Use a runtime SQL user with read/write grants only on `n_l_shop_qa.*`. Create synthetic products, variants, inventory, vouchers, one QA admin, and QA customers. Do not import production users, orders, password hashes, OTPs, or payment records. Verify the QA Render `/health` endpoint and read-only catalog calls before creating test orders. Check the Render and Pages deployment commit IDs match.

## 5. QA acceptance cases

Record counts before and after each case: order, payment transaction, notifications, product and variant stock, and voucher usage.

- Send 2, 5, 10, and 20 concurrent requests with the same actor/key/payload; expect one committed order and one inventory/voucher effect, with remaining responses replaying the same order.
- Reuse a key with a changed payload; expect HTTP 409 and no second side effects. Reuse the same key under another actor; verify actor isolation.
- Simulate a lost response, browser refresh, retry, and backend restart; retry with the same key and verify the committed order is returned.
- Have two customers buy the last unit simultaneously; at most one order may commit. Verify no negative stock or double restoration after repeated cancellation.
- Race customers for the last voucher use. Verify used quantity never exceeds the limit and a failed transaction does not consume a use.
- Force a failure during checkout; verify order, payment, inventory, voucher, cart, and notifications remain consistent after rollback.
- Repeat payment callback/webhook deliveries in sandbox; verify payment/order state and notifications are not duplicated.
- Exercise admin/customer login and permissions, product/category/user/order/payment CRUD, COD, cart synchronization across tabs, OTP, password reset, Google OAuth, and R2 upload/read/delete using QA-only accounts and assets.

These cases are not yet run against TiDB because the workspace has no verified QA endpoint or accounts. Do not substitute local unit/browser tests for database integration evidence.

## 6. Migration and deployment compatibility

Use this order for a QA release, then repeat the same reviewed artifacts for production only after QA acceptance:

1. Record the current backend and frontend commit IDs and confirm the deployed API and frontend still work before starting.
2. Review the migration SQL. Apply additive schema changes first using the QA-only migration user. Verify tables, columns, indexes, and constraints before starting a new backend.
3. Deploy the backend to the separate QA service. Check `/health`, logs, database connection, and existing API behavior. The new backend should tolerate the previous schema during a rolling deploy; if a migration is not backward compatible, do not use a rolling deploy.
4. Deploy the frontend to a QA preview configured for that QA API. Check login, catalog, cart, checkout, admin workflows, and sandbox callbacks. Confirm no production API URL or credential was copied into the preview.
5. Keep the previous frontend/backend artifacts available for application rollback. For an additive migration, rollback the application first while leaving the additive schema in place; do not run a reverse/drop migration automatically. Diagnose and plan any schema cleanup separately.
6. Promote only the exact QA-accepted commit and configuration. Apply the reviewed additive migration before the backend that depends on it, then deploy backend and frontend in that order. Verify health and key flows after each step. Do not change production data or execute paid transactions as part of this QA plan.

The current workspace does not contain Render or Cloudflare deployment credentials, a verified QA service, a QA API endpoint, or a QA branch. These dashboard setup and deployment checks therefore remain pending. The local commits have not been published, so cloud services cannot deploy this new build guard yet. No production deployment was performed. Cloudflare Pages supports environment variables for builds and branch preview deployments; see [build configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/) and [preview deployments](https://developers.cloudflare.com/pages/configuration/preview-deployments/). Render's service environment values are managed in its [environment variables settings](https://render.com/docs/configure-environment-variables).

## 7. Clean up the QA shell

After the run, remove all QA-only environment values from the current shell. Do not save the password or confirmation values in a tracked file.

```powershell
Remove-Item Env:TIDB_HOST, Env:TIDB_PORT, Env:TIDB_DATABASE, Env:TIDB_USER, Env:TIDB_PASSWORD, Env:TIDB_ENABLE_SSL -ErrorAction SilentlyContinue
Remove-Item Env:NLSTORE_QA_HOST_CONFIRMED, Env:NLSTORE_QA_PORT_CONFIRMED, Env:NLSTORE_QA_DATABASE_CONFIRMED, Env:NLSTORE_QA_USER_CONFIRMED, Env:NLSTORE_QA_ACCESS_CONFIRMED, Env:NLSTORE_QA_CLUSTER_ISOLATED, Env:NLSTORE_QA_SCHEMA_CONFIRMED, Env:NLSTORE_QA_EMPTY_DATABASE_CONFIRMED, Env:NLSTORE_QA_SCHEMA_BACKUP_CONFIRMED, Env:CHECKOUT_IDEMPOTENCY_QA_CONFIRMED -ErrorAction SilentlyContinue
```
