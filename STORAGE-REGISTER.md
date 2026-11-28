# Storage register

Core owns dispatch and outbox records through Store; no cookies, browser storage or local files. Dispatch contains tenant, sender/recipient, subject, approved opaque payload reference, purpose, source, idempotency identity, expiry, status and provider reference. Outbox contains tenant, dispatch identity, revision, state and time only. Host persistence must enforce encryption, restricted access, tenant isolation and retention/holds; these are not yet implemented or verified. No raw MIME retained by core.
