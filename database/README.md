# Database migrations and retention

Migrations in `database/migrations` are additive unless their individual notes say otherwise. Production migrations are applied only after an explicit approval and a verified backup.

## Audit log retention

System audit records are retained for 730 days. The web application exposes read-only audit endpoints; it does not expose log editing or deletion. Run `npm --prefix backend run db:prune-audit-logs` to preview eligible rows. Add `-- --apply` only when an operator intends to remove records older than the retention period. The cleanup deletes in batches of 5,000 rows to limit database load.
