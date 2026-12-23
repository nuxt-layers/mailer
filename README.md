# Mailer

Mailer is the platform's outbound email transport service. It accepts authorised correspondence, submits it through an approved route and records what happened, so that callers and operators can deal safely with failure and uncertainty.

The [public contract](CONTRACT.md) is a target that the code here, which sends synthetic mail only, does not yet fully implement; its opening status table lists the differences.

## What it does

- Durable, idempotent admission of one message to one recipient, with a direct single attempt for approved routine purposes.
- Honest outcomes: accepted by the provider, rejected, retryable or unknown. An unknown outcome is never blindly resent.
- Verified delivery, bounce and complaint evidence, kept separate from attempts.
- Route pause and circuit breaking, suppression, quotas, retention, holds, erasure and key rotation.
- An optional operator screen.

It has no mailbox, inbound mail, templates, campaigns or tracking.

## Install

```json
"@nuxt-layers/mailer": "github:nuxt-layers/mailer#master"
```

## Integrate

You need a PostgreSQL database, encryption keys, a transport route and your own access decision. Run the migrations with a separate migration role, then compose the service once on the server. Follow [the version 1 composition](CONTRACT.md#81-composition-and-exports) for the code that exists, or [the version 2 composition](CONTRACT.md#12-composition) when building against the target.

Mailer depends on the platform's identity and access, configuration and clock capabilities, with others for particular features; see [dependencies](CONTRACT.md#72-dependencies-and-open-reconciliation).

## Documentation

- [Public contract](CONTRACT.md)
- [Storage register](STORAGE-REGISTER.md)
- [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md)
- [Changes](CHANGELOG.md)
- [Resources](RESOURCES.md)
- [Licence](LICENSE)
