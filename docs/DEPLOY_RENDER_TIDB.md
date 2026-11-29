# Render + TiDB Cloud deployment

The Express backend runs as a Render Web Service. It reads Render's `PORT` automatically and connects to TiDB Cloud over the MySQL protocol using `mysql2` with TLS enabled.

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

Import the current project schema/data into the TiDB database before starting the service. The checked-in MariaDB dump is a local backup and is ignored by Git; apply the project's schema and required migrations in TiDB Cloud. Review any MariaDB-only syntax or engine options if an import reports errors. TiDB Cloud is MySQL compatible, but it does not automatically receive migrations from the application.

## Frontend and authentication

The browser frontend must call the Render API URL in `frontend/assets/js/app-config.js`. The frontend's deployed origin must be listed in `CLIENT_ORIGINS` (comma-separated, no trailing slash) and set as `PUBLIC_FRONTEND_ORIGIN`. Keep `PUBLIC_BACKEND_ORIGIN` set to the Render service URL if OAuth is used, and register these exact callback URLs with Google/Facebook:

- `https://<render-service>.onrender.com/api/v1/auth/google/callback`
- `https://<render-service>.onrender.com/api/v1/auth/facebook/callback`

Set the matching `GOOGLE_CALLBACK_URL` / `FACEBOOK_CALLBACK_URL` in Render. After deployment, check `https://<render-service>.onrender.com/health`; it should return HTTP 200 and report a healthy database connection.
