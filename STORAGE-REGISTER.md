# Mailer storage register

Candidate synthetic-only development. No client storage, cookies, tracking or inbox.

| Mechanism | Data and purpose | Isolation and access | Lifecycle |
| --- | --- | --- | --- |
| PostgreSQL dispatch | tenant, opaque ID, keyed idempotency identity, revision/state/due time; AES-256-GCM sealed dispatch including sender, recipient, subject, opaque payload reference, purpose, source, expiry, attempts, route and correlation | scoped runtime pool, tenant RLS and server permissions; separate host-held keys | essential for custody and retries; retention/erasure and rotation not implemented; synthetic only |
| PostgreSQL event | tenant, opaque dispatch/event IDs, revision/state, UTC observation, attempt, opaque route and policy revision, relay acknowledgement | same scope; immutable event body | essential for history/outbox; retention and legal holds pending |
| PostgreSQL provider evidence | tenant, keyed provider-event identity and fingerprint, dispatch ID, attempt, opaque route, disposition, source/observation time and independent revision | same tenant RLS; verifier must authenticate/correlate, no raw provider payload | essential for qualified evidence; retention/hold pending |
| PostgreSQL controls and history | tenant, kind, keyed target digest, revision, blocked flag, attributable subject and opaque reason, action and time | scoped runtime role, tenant RLS; no raw suppressed recipient | essential for native suppression and pause; retention/hold pending |
| SMTP provider | envelope, subject, approved text, correlation and technical reply | host-bound route, synthetic Mailpit or authenticated TLS; provider privacy and transfer review pending | provider custody/retention not inferred |

No consent-dependent optional storage. Host determines lawful basis and notices; synthetic fixtures must contain no real personal data. Missing durable storage fails closed. Production is blocked by incomplete retention, key lifecycle and provider review.
