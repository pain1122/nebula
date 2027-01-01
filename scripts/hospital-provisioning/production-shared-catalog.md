# Private shared catalog worker

Use only in an isolated Linux qualification environment until independently accepted. Requires the 45-entry central ledger, the matching pinned controller and owner images with these commands included, and a recorded private runtime with 40 owner migrations. Registry must remain disabled and directory inactive. No public routing, content import, OTP, scanner or PDF launch is performed.

## Operator inputs

Use private stdin JSON and independently supplied process pins. Keep credentials out of arguments, files in Git, logs and receipts. Hash structured values with planDigest from production-resource-layout.mjs. Hash secrets as UTF-8 with SHA-256. All digests use lowercase hex.

- Preserve the packet 1 plan, files proof, runtime proof, pins, normalized profile with logos and vaulted operator password. Before attaching, call the packet 1 inventory action again and retain its inventory as private_inventory. Only the event generation is normalized for comparison to the prior resource digest.
- Use three distinct new random 32-byte hex values for token, reader_password and media_token.
- binding has app and db from pins, subnet (a dedicated vacant 10.X.Y.0/29), reader_sha256, media_sha256 and projection_sha256. Use null for first creation. For another owner pin the independently accepted projection_sha256. The worker never replaces a pre-existing projection.
- approval has stage attach-shared-catalog, run_id, plan_sha256, worker_id (UUID), issued_at (epoch seconds), generation (runtime.generation + 1), runtime_sha256, binding_sha256, media_sha256 and token_sha256. Supply its independent digest as CHECKUPINO_HOST_SHARED_APPROVAL_SHA256. The authorization lasts 600 seconds. Reapprove after expiry.
- Pass action, plan, files, runtime, pins, private_inventory, profile, password, token, reader_password, media_token, binding and approval through stdin. Use install then verify. For record include the exact verified proof under proof and supply its independently accepted digest as CHECKUPINO_HOST_SHARED_RECEIPT_SHA256. Record repeats readback and atomically records the token hash, event and audit. The owner stays disabled.
- The database container must supply its existing MYSQL_ROOT_PASSWORD internally. No password is passed in a command argument. The host must serve the main domain with a trusted certificate over the private bridge gateway (.1). Only the pinned central DB (.2) and owner app (.3) join the internal network. A TLS or routing failure stops the operation. Never disable TLS validation.
- The Compose overlay is generated in memory from the approved binding and vault. Preserve those inputs for later owner app changes. Plain private Compose recreation omits the shared settings. Do not use a general compose up on this owner.

## Rehearsal

Run from the candidate root. The last three commands require a disposable Linux Docker host with the preceding real runtime receipt and prepared private inputs. The names below are references to protected inputs supplied by the broker.

    node --test scripts/hospital-provisioning/production-shared-catalog.test.mjs scripts/hospital-provisioning/production-private-runtime.test.mjs scripts/hospital-provisioning/production-inventory.test.mjs
    node scripts/acceptance/production-plan.mjs "$vendor" "$phpImage" "$mysqlImage" --private-artifact-bridge "$nodeImage" "$panelDirectory" "$panelManifest"
    node scripts/hospital-provisioning/production-shared-catalog.mjs < "$install_input"
    node scripts/hospital-provisioning/production-shared-catalog.mjs < "$verify_input"
    node scripts/hospital-provisioning/production-shared-catalog.mjs < "$record_input"

Require two independent owners, one reused projection, exact 11 per-view SELECT grants, denied source-table reads and writes, no other network members, 41 owner migrations, 45 central migrations and identical published counts. Verify foreign credentials fail and the opposite owner survives revocation. Expect a disabled-owner denial only. A positive media test with real version and asset IDs requires later protected activation.

## Rollback

With a fresh approval for stage revoke-shared-catalog and the same binding, run the same worker with action revoke. The operator password, profile and reader/media secrets may be omitted for revocation. This records a terminal revocation, recreates only the private owner app, disconnects the central DB, drops only the owned account and removes only the empty approved network. The 41st migration, existing reference data and central projection remain in place. Never delete the volumes or overwrite partial DDL. Stop on foreign identity, incomplete schema or broken inventory and reconcile before retry. Activation must reject any terminal revocation.
