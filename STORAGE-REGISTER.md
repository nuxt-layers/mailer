# Mailer storage register

Candidate synthetic-only. No browser persistence, tracking, inbox or mailbox. Tenant-scoped PostgreSQL uses server-authorised operations, scoped runtime role, forced RLS, separately controlled migration role. No real personal data.

| Store | Fields/purpose | Protection and lifecycle |
|---|---|---|
| dispatch | tenant, opaque ID, keyed identity, revision/state/due/retention time, route/mode/key ID; sealed envelope/subject/payload reference, source/purpose/attempt/policy | AES-256-GCM with versioned key and authenticated tenant/ID/key ID; essential custody. Explicit due/early erasure only after lawful decision, hold and acknowledged outbox checks; bounded re-encryption |
| event | tenant, event and dispatch IDs, state, independent stream/revision, time, attempt, route/policy/evidence and acknowledgement | essential history and outbox; erased after acknowledged custody plus dispatch disposition. Independent subscriber retention is not controlled here |
| evidence | keyed event identity/fingerprint, dispatch/attempt/route, kind, source/observation time, revision | essential qualified evidence; no raw callback; erased with dispatch, hold and outbox checks |
| hold and hold_history | tenant/dispatch, hold revision, flag, subject, action, opaque reason and time | holds prevent disposal; explicit privileged release and audit receipt; removed only during authorised dispatch disposition |
| tombstone | tenant, keyed idempotency identity, opaque dispatch ID, erasure time | essential replay refusal after erasure; retained without payload; separate lawful expiry/anonymisation policy still required; no claim of anonymous data |
| control/control_history | tenant, kind, keyed target digest, revision, flag, attributable opaque assertion | essential route/suppression; no raw recipient address; independent lawful suppression retention/release and history disposal unresolved |
| quota | tenant, kind, minute bucket, route discriminator, count | essential abuse protection; counters older than 24 hours can be pruned explicitly |
| circuit | tenant, opaque route, failure count, open-until | essential provider degradation control; no content; route retirement lifecycle pending |
| key_policy | schema singleton, active key ID, schema version | no secret; operator-controlled, runtime read-only; old-key writers fenced; keys held by host secret manager |
| Mailpit/transport | synthetic envelope, approved text, subject, message correlation | local SMTP/optional bounded positive inspection; provider custody/retention independent, no provider deletion claim |

No consent-dependent optional browser storage. Host determines lawful basis, notices, legal holds, backup protection and independent provider/Audit/MQ disposal. Erasure removes local payload/records within documented limits, not backups or third parties. Stable identity key rotation, tombstone/control retention and full legal integration remain unverified. Missing durable storage or mandatory policy fails closed; production disabled.
