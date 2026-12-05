# Mailer public development contract

Candidate implementation, version 0.1.0. Headless server service; no Nuxt or browser runtime. Outbound only. Provider acceptance is not delivery or human receipt. No business outcome is owned by Mailer.

## Install

Development uses Node 26.14.0, pnpm 12.25.1 and TypeScript 6.0.3 (application-test-template baseline 4d84362). Install the candidate from its exact Git revision only after generated dist and the frozen lockfile are committed. Accepted development consumption uses master after independent acceptance. Maintainers run pnpm build to regenerate dist.

## Settings and host passes

One composition: `await composeMailer({ database, transport, resolveCaller, decide, eligibility, now, publish?, confirmQuiescent? })` from @nuxt-layers/mailer. The host supplies a scoped pg-compatible runtime pool, its provisioned schema and runtime role, and two separate 32-byte secret keys (AES-256-GCM record encryption and HMAC idempotency identity). Before startup, an operator runs `runMailerMigrations(migrationPool, schema, runtimeRole)` with the separate migration role. Runtime checks role and forced RLS, not operational recovery. No implicit memory store, bootstrap credentials or infrastructure provisioning. Never expose the pools, key material or provider to client code.

- resolveCaller(context) returns { tenantId, subjectId, assurance } or undefined; decide(caller, action, resource) returns { allowed, reason }; unavailable or ambiguous decisions never grant access. Use trusted server-side contexts only.
- eligibility(caller, instruction) returns { route, version, maxAttempts, backoffMs } or undefined. It must enforce sender/domain authentication, immutable content approval, explicit direct-caller purpose, notification preference, lawful purpose, suppression, anti-abuse quota and required Audit receipt/risk policy, with policy provenance. Missing compulsory policy blocks admission/execution. Limits: 1–20 attempts; base delay 1 second–24 hours; exponential cap 24 hours. No implicit failover. now() returns valid UTC epoch milliseconds; host supplies qualified time where mandated.
- transport: either SMTP options { route, host, port, mode, implicitTls?, auth?, resolveText } or trusted provider { submit(route, dispatch), reconcile(dispatch), readiness() }. Result kinds accepted with reference, rejected, retryable (definitive non-submission only), unknown. SMTP resolves immutable approved plain text only (256 KiB); no HTML, raw MIME, attachment, file/URL retrieval or tracking. Credentials and fixed endpoint are host-only. authenticated-tls requires credentials and validated TLS (implicit or mandatory STARTTLS); synthetic-desktop permits only Mailpit 127.0.0.1 or mailpit port 1025, .test envelopes and synthetic content outside production. No external relay. DNS posture and egress remain host/provider obligations.
- publish(event) optionally returns true only after independent durable custody; unavailable means events remain in outbox. confirmQuiescent(dispatch) optionally returns true only if the prior worker is definitively stopped and cannot still submit. Without it interrupted attempts stay blocked. The low-level createMailer(ports) is for explicitly supplied conforming stores and isolated fixtures; operational composition uses PostgreSQL.

## Server functions

All actions require caller resolution and explicit decisions. Instruction fields: sender, recipient, subject, payloadRef, purpose, source, idempotencyKey, expiresAt (UTC milliseconds). One simple ASCII mailbox per envelope; no header injection. IDs and references bounded. No arbitrary client-submitted content resolution.

- submitMail(ctx,instruction): stable redacted dispatch summary; matching tenant/idempotency replay returns existing record after authorisation/eligibility; mismatch rejects. Expired input rejects.
- getDispatch(ctx,id), listDispatches(ctx,limit=50), listFailures(ctx,limit=50), getAttemptHistory(ctx,id): protected read-only results, no sends; lists cap at 100, history at 256; no completeness claim.
- dispatchPending(ctx,id,revision): atomically claims a due pending revision before provider submission; rechecks eligibility and expiry. Definite failure backs off; uncertain outcome blocks resending. A later database failure can leave attempting; never retry blindly.
- cancelPendingDispatch(ctx,id,revision): queued/retryable only.
- recoverInterruptedAttempt(ctx,id,revision): requires quiescence confirmation, changes attempting to outcome-unknown without sending.
- reconcileAttempt(ctx,id,revision): only outcome-unknown; trusted provider must authenticate/correlate evidence; only definitive non-submission permits another attempt. SMTP cannot query provider evidence and returns unknown.
- relay(ctx,limit=50): protected tenant-scoped event delivery, at-least-once; only independently acknowledged events checkpoint. Subscribers deduplicate stable tenant/event identity. Queries never call relay.
- getTransportReadiness(ctx): transport-reachable or unavailable; not sender, policy, quota or delivery qualification.

Summary: id, revision, state, attempts, nextAt. States queued, attempting, provider-accepted, provider-rejected, retryable, outcome-unknown, expired, cancelled. Technical events carry id, tenant, dispatchId, revision, state, at and schemaVersion 1. No body, address or provider credentials in events. SMTP reference is a locally generated correlation ID, not remote delivery evidence. Errors use MailerError codes (MAIL_DENIED, MAIL_INVALID, MAIL_BLOCKED, MAIL_CLOCK, MAIL_EXPIRED, MAIL_CONFLICT, MAIL_IDEMPOTENCY_CONFLICT, MAIL_NOT_FOUND, MAIL_STATE, MAIL_NOT_DUE, MAIL_STORE_UNAVAILABLE, MAIL_STORE_INTEGRITY, MAIL_DATABASE_CONFIG, MAIL_DATABASE_ROLE, MAIL_TRANSPORT_CONFIG, MAIL_RELAY_UNAVAILABLE, MAIL_INVALID_ID). Unexpected host errors must be mapped to a safe external response.

## Storage and availability

Dispatch and technical events commit in a single tenant-scoped transaction. RLS is additional containment, not a substitute for server authorisation; runtime credentials must be confined to trusted Mailer server code. The immutable instruction and dispatch metadata are encrypted, while tenant, opaque IDs, revision, state and minimised event history remain queryable. The host must protect keys, backups and transport connections. This candidate has no implemented retention/erasure or key rotation, so use synthetic data only until those lifecycle controls and provider transfer/retention review are implemented. DB-01 and ML-01 independent acceptance remain pending. No GUI, direct-send mode, authenticated callbacks, delivery/bounce evidence, route controls or SMTP reconciliation yet; no production use or claims of complete conceptual conformance.
