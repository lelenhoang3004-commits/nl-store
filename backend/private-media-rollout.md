# Private media staged rollout and rollback

## Write gate

`PRIVATE_MEDIA_WRITES_ENABLED` is opt-in. Only the exact environment value `true` enables new Customer review/support/return and Shipper delivery-proof writes or persistence of support-message media references. An unset value or any other value returns HTTP 503 `PRIVATE_MEDIA_WRITES_DISABLED` before an object or private reference is written. These paths never fall back to the public bucket. Public catalog, CMS, and Mix & Match image uploads remain on their existing public path.

The setting is read at process startup. Changing it in Render requires the service to restart/redeploy. Keep Render Auto-Deploy disabled and verify the active release after changing it.

## Staged release

1. Deploy the private-media-aware backend with `PRIVATE_MEDIA_WRITES_ENABLED=false`. Confirm health, legacy media reads, authorization, and the expected 503 on a synthetic private-upload request. Do not run the reference migration in this phase.
2. If this phase fails before any private references are created, the public-only backend can be restored after a read-only check confirms no `private-media://` references exist.
3. Keep the private-media-aware backend running while the approved migration copies objects and changes references. The read path supports both legacy public URLs and `private-media://`; leave the write gate off during this phase.
4. Verify migrated references and private reads. Then set the flag to `true`, restart the backend, and verify a synthetic upload/read/delete through the approved isolated test path.

## Rollback boundary

The public-only backend at `9bccebd76cef384ef2c2e3e4294a74b252f3d7fa` does not understand `private-media://`. After the first such reference is written, including by the migration, do not roll back to that SHA. Turn the write gate off to stop new private uploads, keep a backend that can read both formats online, and repair forward. A flag-off process continues serving existing private and legacy media reads; it only rejects new private uploads.

The first release that contains this write gate must itself be reviewed and deployed before migration. This gate does not make an older public-only backend compatible with private references. For a later application release, designate and test a rollback SHA that includes both dual-read support and this write gate before enabling migration or private writes.

If private R2 is missing, misconfigured, or returns an error, private writes fail closed. Never route sensitive media to the public bucket as a recovery action. Public product image writes are independent and remain available.
