# Mailer public contract

`@nuxt-layers/mailer` is the platform's outbound email transport service. It admits authorised correspondence, submits it through an approved route, and records what happened so that callers and operators can deal safely with failure and uncertainty.

**Version 2.0.0-target.** This is the target contract for contract version 2. It is not implemented, released or verified. It keeps the version 1 surface provided by the candidate implementation, package version 0.1.0, as described in [§1.3](#13-compatibility-and-versioning) and [§8](#8-version-1-compatibility-surface).

| Area | In the candidate implementation (0.1.0) | Target only (version 2) |
|---|---|---|
| Composition | `composeMailer` for `synthetic-development` only | `contractVersion: 2`; `live-acceptance` and `production` modes |
| Sending | Durable and direct send of plain text to `.test` addresses | Reply-To, HTML, attachments, internationalised envelopes, `createMailPort` |
| Transport | Synthetic SMTP to Mailpit, or a synthetic adapter | Authenticated TLS SMTP and live provider adapters |
| Recovery and controls | Retry, reconciliation, circuit, suppression, holds, erasure, key rotation | `retryDispatch`, `closeUnresolved`, `releaseSuppression`, export, summary, retry jitter |
| Integration | Host-supplied `eligibility` policy; IAM and Configuration bridges | Declared settings, permissions, error catalogue, content, constraint and accountability ports |
| Privacy | None | Notice facet ([§4.9](#49-privacy-notice-binding)) |
| HTTP and screens | No routes; one optional operator component | `./nuxt` entry, protected HTTP API, operator workspace, help and message catalogues |
| Verification | No independent acceptance | All of [§7.5](#75-acceptance-requirements) |

Words follow their RFC 2119 meaning: **must** is mandatory, **should** recommended, **may** optional. Unless a heading or sentence says "version 1", this document states version 2 behaviour. Standards named here are identified in this repository's resource register.

Provider acceptance is not delivery, and delivery is not human receipt. Mailer has no mailbox, inbound mail, templates, campaigns, address book, open or click tracking, and it is not an SMTP server.

## 1. Install

```json
"@nuxt-layers/mailer": "github:nuxt-layers/mailer#master"
```

- Native ECMAScript modules with TypeScript declarations. No CommonJS build and no install scripts. Compiled output is committed with its source.
- Server-side only, on Node.js `>=26.14.0 <27`. The core needs neither Nuxt nor Vue. Importing it in browser code is unsupported.
- A PostgreSQL database and a transport route are mandatory. There is no in-memory, file or permissive fallback.

### 1.1 Entry points

| Import | Contents | Peers |
|---|---|---|
| `@nuxt-layers/mailer` | Composition, service, ports, types, migrations, declarations | None |
| `@nuxt-layers/mailer/nuxt` (target) | Nuxt module: HTTP routes and operator workspace | `nuxt`, `vue`, both optional |
| `@nuxt-layers/mailer/operator` | Version 1 operator component ([§6.2](#62-version-1-operator-component)) | `vue`, optional |
| `@nuxt-layers/mailer/tailwind.css` | Tailwind source registration for the presentation | Theme Manager |

No other import path is public.

### 1.2 Composition

One database setup, one composition call, at most 50 lines of host wiring excluding the port implementations.

```ts
import { composeMailer, runMailerMigrations } from '@nuxt-layers/mailer'

// Operator process only, with the separate migration role.
await runMailerMigrations(migrationPool, 'mailer', 'mailer_runtime', 'key-2026-01')

// Server process, with the runtime role.
export const mailer = await composeMailer<ServerContext>({
  contractVersion: 2,
  mode: 'synthetic-development',
  installationId,
  database: { pool, schema: 'mailer', runtimeRole: 'mailer_runtime', encryptionKey, encryptionKeyId: 'key-2026-01', identityKey },
  resolveCaller,          // §3.1
  decide,                 // §3.2
  settings,               // §2
  clock,                  // §3.3
  content,                // §3.4
  transports: { primary: { kind: 'smtp', host: 'mailpit', port: 1025, security: 'synthetic-desktop' } },
  accountability,         // §3.6
})
```

```ts
type Mode = 'synthetic-development' | 'live-acceptance' | 'production'
composeMailer<E>(options: MailerComposition<E>): Promise<MailerService<E>>
declare function defineMailer<E>(factory: () => Promise<MailerService<E>>): () => Promise<MailerService<E>>
interface MailerComposition<E> {
  contractVersion: 2
  mode: Mode
  installationId: Uuid
  database: DatabaseOptions                            // §8.1
  resolveCaller(context: E): Promise<MailerCaller | undefined>
  decide: MailerDecide
  settings: MailerSettingsPort
  clock: MailerClock
  transports: Readonly<Record<string, MailerRoute>>    // keyed by route identifier
  content?: MailerContentPort
  accountability?: MailerAccountabilityPort
  constraints?: MailerConstraintsPort
  assessment?: MailerAssessmentPort
  procedures?: MailerProceduresPort
  liveAllowlist?(route: string): Promise<readonly string[]>
  confirmQuiescent?(attempt: AttemptContext): Promise<boolean>   // true only if the old worker cannot still submit
  privacy?: MailerPrivacyBinding<E>                    // §4.9
  verifyProviderEvidence?: MailerEvidenceVerifier      // §3.7
  deliver?(event: MailerEvent): Promise<boolean>
  diagnostics?(record: MailerDiagnostic): void
}
```

Composition refuses, with a `MailerError`, and starts nothing when: a required port is missing; the mode does not match the route security; a setting is missing or invalid; the database role, schema version or active encryption key is wrong; or a test substitute is supplied outside a test process.

`composeMailer` without `contractVersion` is version 1 ([§8](#8-version-1-compatibility-surface)).

The service has `shutdown(): Promise<void>`. It stops new admissions and claims, waits up to the shutdown timeout for submissions in flight, then leaves unfinished claims for recovery. It closes only resources Mailer opened; the host owns the database pool.

With Nuxt, the host adds the module and one composition file:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@nuxt-layers/mailer/nuxt'],
  mailer: { composition: '~~/server/mailer', http: true, workspace: true, path: '/mailer' },
})
// server/mailer.ts
import { composeMailer, defineMailer } from '@nuxt-layers/mailer'
export default defineMailer(() => composeMailer({ contractVersion: 2, /* ports */ }))
```

`http` and `workspace` default to `false`. `workspace: true` requires `http: true`. `path` defaults to `/mailer`.

### 1.3 Compatibility and versioning

- The package follows semantic versioning. The contract version changes only for an incompatible change to public behaviour.
- Version 2 is additive. The version 1 exports, signatures, permission action strings, `MAIL_*` codes, events and component properties keep their meaning.
- Version 1 is deprecated once version 2 is accepted. It remains for at least one released minor version after a deprecation notice in `CHANGELOG.md`, and is removed only in a major version with consumer acceptance.
- Additive changes may add optional fields, operations, states and event kinds. Consumers must ignore unknown fields and treat an unknown state or event kind as unknown, never as success.
- **Data upgrade.** Storage moves from schema 2 to schema 3 through `runMailerMigrations`. The migration must preserve committed and unknown history, identity digests and tombstones. It must not send anything. Version 1 records remain readable through version 1 operations; version 2 never claims or sends them. A process that does not support the schema refuses to start. The unsupported draft schema 1 is not upgraded.

## 2. Settings

Configuration owns approved values and revisions. Mailer declares the keys, validates them and enforces the floors. Secrets and recipient addresses are never settings.

```ts
interface MailerSettingsPort {
  read(input: { scope: MailerScope; keys: readonly MailerSettingKey[] }): Promise<MailerSettingsAnswer>
}
interface MailerSettingsAnswer {
  revision: string
  observedAt: string
  values: Partial<Record<MailerSettingKey, unknown>>   // absent means not set
  unavailable: readonly MailerSettingKey[]             // could not be established
}
declare function createConfigurationSettingsPort(options: {
  resolveScopeEffective: ConfigurationResolver         // Configuration's published server operation
  callerFor(scope: MailerScope): Promise<unknown>
}): MailerSettingsPort
type MailerSettingKey = `mailer.${string}`             // the keys in the table below
interface MailerSettingDeclaration {
  key: MailerSettingKey; version: number; schema: unknown /* Zod */; scopes: readonly ('platform' | 'tenant' | 'group')[]
  sensitivity: 'organisational'; risk: 'routine' | 'high' | 'critical'; default?: unknown
}
declare const MAILER_SETTINGS: readonly MailerSettingDeclaration[]
```

Precedence: installation floors and ceilings, then the tenant or installation-service policy, then an approved group or source policy, then route and purpose constraints. A narrower scope may tighten a limit and never loosen one. Callers cannot override settings. All values used by one operation must come from one scope and revision. A missing required value, an unavailable value or a mixed revision blocks the operation (`mailer.policy_unavailable`). Changes apply to new admissions and are re-evaluated at claim time; they never lower a dispatch's risk or extend its expiry or retry budget.

The composed `mode` and the setting `mailer.mode` must agree.

```ts
interface RoutePolicy {
  id: string; senderDomains: readonly string[]; region: string; smtputf8: boolean; html: boolean; attachments: boolean
  assuranceRevision: string; approvedUntil: string; attemptsPerMinute: number; status: 'approved' | 'suspended'; alternates: readonly string[]
}
interface SenderPolicy { sender: string; replyTo: readonly string[]; purposes: readonly string[]; tenantId: Uuid | null; dnsAssuranceRef: string; approvedUntil: string }
interface PurposeDefinition {
  id: string; sourceOwner: string; risk: 'routine' | 'high' | 'critical'; route: string; direct: boolean
  maxLifetimeMs: number; requiresConsent: boolean; requiresAssessment: boolean; procedure?: string; marketing: boolean; approvedUntil: string
}
interface CallbackTrust { route: string; verifierRef: string; replayWindowMs: number }
interface AuditPolicy { purposes: readonly string[]; actions: readonly string[] }   // adds to the compulsory floor
```

`mailer.routes`, `mailer.sender-policy` and `mailer.purposes` are arrays of these. `marketing: true` is refused on a route approved only for transactional mail.

| Key | Type and default | Constraints |
|---|---|---|
| `mailer.mode` | `synthetic-development` \| `live-acceptance` \| `production`; required | Installation scope; never defaults to live |
| `mailer.routes` | Route registry; required | Identifier, sender domain, region, capabilities, assurance revision and expiry, provider quotas, status, ordered alternates. No endpoints or secrets |
| `mailer.sender-policy` | Approved senders, domains, Reply-To addresses, purpose and scope binding; required | Current approval mandatory. Sender addresses are organisational mailboxes, not personal ones |
| `mailer.purposes` | Purpose registry: source, risk, eligibility requirements, content approval, expiry limit, direct flag; required | Direct defaults to `false`; risk `routine` \| `high` \| `critical` |
| `mailer.approval-validity` | Expiry of each approval; required | Expired approval blocks submission |
| `mailer.execution` | Durable worker enabled; `true` | Scan intervals as in §7.1; batches at most 100 |
| `mailer.max-attempts` | integer, 5 | 1–20; direct is always 1 |
| `mailer.backoff-ms` / `mailer.backoff-cap-ms` | 30000 / 3600000 | 1 s to 24 h; a provider retry-after is respected |
| `mailer.max-lifetime-ms` | 24 h routine, 10 min security | 1 min to 366 days; never outlives the source's token |
| `mailer.admissions-per-minute` / `mailer.attempts-per-minute` | 60 / 60 | 1–10000 per scope |
| `mailer.max-parallel` | 5 | 1–100 per scope and route |
| `mailer.source-admissions-per-minute` / `mailer.group-admissions-per-minute` / `mailer.source-max-parallel` | 30 / 60 / 2 | Never above the scope limit; switching account does not reset them |
| `mailer.max-pending` | 10000 | 1–100000 per scope |
| `mailer.installation-pending` / `mailer.installation-rate` | 100000 / 600 per minute | Up to 1000000 and 10000, within provider limits |
| `mailer.failure-threshold` / `mailer.cooldown-ms` | 5 / 60000 | 1–20; 1 s to 24 h |
| `mailer.failover` | `false` | Ordered approved alternates, only after definite non-submission |
| `mailer.transport-timeout-ms` | 30000 | 5–60 s |
| `mailer.content-timeout-ms` / `mailer.reconciliation-timeout-ms` | 10000 / 10000 | 1–30 s |
| `mailer.shutdown-ms` | 60000 | 10–120 s |
| `mailer.max-text-bytes` / `mailer.max-html-bytes` | 262144 / 524288 | May only be lowered |
| `mailer.max-attachments` / `mailer.max-attachment-bytes` / `mailer.max-message-bytes` | 10 / 10485760 / 15728640 | May only be lowered; a lower provider limit wins |
| `mailer.retention-ms` / `mailer.payload-retention-ms` | 90 days / 7 days | 1 min to 366 days; payload not beyond technical retention except under hold |
| `mailer.replay-horizon-ms` | 366 days | Must cover the source's replay window |
| `mailer.audit-policy` | Purposes and actions needing independent evidence | Compulsory floors cannot be disabled |
| `mailer.callback-trust` | Route to verifier profile and replay window | Window at most 5 min unless a reviewed protocol needs another bound |
| `mailer.presentation` | `false` | Enables the operator workspace |

**Live recipient allowlist.** In `live-acceptance` the host must pass `liveAllowlist: (route: string) => Promise<readonly string[]>`. It is a protected deployment input, not a Configuration value, because it holds addresses. An empty or unavailable list refuses every send. It is never consulted in synthetic mode and never enables external relay.

## 3. Host passes

Every port is required unless marked. A port that throws, times out or returns a malformed answer is treated as unavailable, and the operation fails closed.

| Port | Needed | When unavailable |
|---|---|---|
| `database` | Always | Refuse; never use volatile state |
| `resolveCaller`, `decide` | Always | Deny |
| `settings` | Always | Block affected operations |
| `clock` | Always | Block claims, expiry, retention and disposal |
| `content` | Reference content and attachments | Defer until expiry; never send |
| `transports` | Always | Reject invalid configuration; keep uncertain submissions |
| `accountability` | High or critical risk and privileged actions | Block those actions |
| `constraints` | Live modes and all disposal | Block live sending and disposal |
| `assessment` | Live content needing inspection | Do not send |
| `procedures` | Actions that need an approved procedure | Block |
| `verifyProviderEvidence` | Optional | Callbacks are refused |
| `privacy` | Optional | No notice facet; a selected notice stays pending or failed at Privacy |
| `deliver` | Optional | Events stay in the outbox |
| `diagnostics` | Optional | Sending is unaffected |

### 3.1 Caller

```ts
type Uuid = string
interface MailerCaller {
  installationId: Uuid
  tenantId: Uuid | null                 // null only for installation-service scope
  ownerGroupId: Uuid | null             // required with a tenant
  authorityRef: string | null           // required without a tenant
  subjectId: Uuid | null                // never an email address
  actor: 'person' | 'service' | 'worker'
  assurance: { level: 1 | 2 | 3; phishingResistant: boolean; authenticatedAt: string | null } | null
  correlationId?: string
}
type MailerScope =
  | { installationId: Uuid; kind: 'tenant'; tenantId: Uuid; ownerGroupId: Uuid }
  | { installationId: Uuid; kind: 'installation-service'; authorityRef: string }
resolveCaller(context: E): Promise<MailerCaller | undefined>
```

The host derives every field from trusted server state. Client-supplied tenant, group, route or dispatch identifiers only select; they grant nothing. An absent, ambiguous or mismatched context is refused. A missing tenant never implies installation scope, and there is no default tenant. `installationId` must equal the composed value. Anonymous callers are never accepted: a public workflow asks its owning server service to send.

### 3.2 Access decision

```ts
type MailerAction = 'submit' | 'submit_direct' | 'execute_direct' | 'submit_high' | 'submit_critical'
  | 'read' | 'evidence_read' | 'status' | 'report_read' | 'execute' | 'maintain' | 'cancel' | 'retry' | 'reconcile'
  | 'route_control' | 'suppression_read' | 'suppression_control' | 'retention_read' | 'retention' | 'hold_control' | 'export' | 'key_control'
type MailerPermission = `mailer:${MailerAction}`
type MailerDecide = (caller: MailerCaller, permission: MailerPermission, resource: MailerResource) =>
  Promise<{ allowed: boolean; reason: string; validUntil?: string }>
interface MailerResource {
  type: 'mailer'
  kind: 'scope' | 'source' | 'dispatch' | 'route' | 'suppression'
  id: string
  scope: MailerScope
}
declare function createAuthorisationDecide(options: {
  authorise: AuthorisationAuthorise                    // Authorisation's published authorise operation
  inputFor(caller: MailerCaller, permission: MailerPermission, resource: MailerResource): Promise<unknown>
}): MailerDecide
```

Only `allowed: true` with an unexpired `validUntil` permits. Step-up, unavailable and deny all refuse. The adapter maps outcomes and never decides. `AuthorisationAuthorise` and `ConfigurationResolver` are the published server operations of those capabilities, passed by reference. The host registers `MAILER_PERMISSIONS` with Authorisation and supplies the resource's real owning group. IAM Integration publishes no single caller and access port yet; the member contracts are adapted here without moving identity or policy into Mailer.

### 3.3 Clock

```ts
interface MailerClock {
  now(): string                                        // UTC ISO 8601, milliseconds
  assurance(): Promise<{ state: 'trusted' | 'degraded' | 'untrusted'; observedAt: string; uncertaintyMs: number | null }>
}
```

`now` follows the Clock contract. A reading is not assurance. `untrusted`, or an unavailable assessment, blocks claims, expiry, retention and disposal (`mailer.clock_unavailable`). Mailer never invents time.

### 3.4 Content

```ts
interface MailerContentPort {
  resolve(ref: ContentRef | AttachmentRef, context: { scope: MailerScope; purpose: string }, signal: AbortSignal):
    Promise<{ bytes: Uint8Array; mediaType: string } | { unavailable: true }>
}
```

The originating content owner approves and renders content. Mailer checks the SHA-256 digest, size and media type of the resolved bytes and refuses any mismatch. It never fetches a URL or path, renders a template, translates or alters approved text.

### 3.5 Transport

```ts
type MailerRoute = SmtpRoute | TransportAdapter
interface SmtpRoute {
  kind: 'smtp'
  host: string
  port: number
  security: 'synthetic-desktop' | 'starttls-required' | 'implicit-tls'
  auth?: { username: string; password(): Promise<string> }
  inspectMailpit?: boolean                             // synthetic only
}
interface TransportAdapter {
  kind: 'adapter'
  synthetic: boolean
  capabilities(): { smtputf8: boolean; html: boolean; attachments: boolean; maxMessageBytes: number }
  submit(message: OutboundMessage, attempt: AttemptContext, signal: AbortSignal): Promise<SubmitResult>
  reconcile(attempt: AttemptContext, signal: AbortSignal): Promise<SubmitResult>
  readiness(): Promise<{ state: 'transport-reachable' | 'unavailable' }>
}
interface AttemptContext { dispatchId: Uuid; attempt: number; route: string; messageId: string; approvedUntil: string; expiresAt: string }
interface OutboundMessage {
  sender: string; recipient: string; replyTo?: string; subject: string; messageId: string
  text: string; html?: string
  attachments: readonly { filename: string; mediaType: string; bytes: Uint8Array }[]
}
type SubmitResult =
  | { kind: 'accepted'; reference: string }            // the provider took responsibility
  | { kind: 'rejected'; category: 'permanent-recipient' | 'permanent' }
  | { kind: 'retryable'; retryAfterMs?: number }       // definitely not submitted
  | { kind: 'blocked' }                                // refused by policy before submission
  | { kind: 'unknown' }                                // may have been submitted
```

- For SMTP, a transient reply before the message is accepted is `retryable`; a permanent reply is `rejected`; a connection lost after message data was sent, without a reply, is `unknown`.
- Mode and security must agree. `synthetic-development` allows only `synthetic-desktop` SMTP (host `127.0.0.1` or `mailpit`, port 1025, `.test` envelopes, no authentication) or an adapter with `synthetic: true`. Live modes forbid both and require certificate and host name verification with no plaintext downgrade.
- An adapter must return `unknown` whenever it cannot prove non-submission, and must re-check `approvedUntil` and `expiresAt` before submitting. A thrown error or timeout is `unknown`.
- A provider having no matching report is not proof of non-submission.
- The production reference route is Zoho CPaaS transactional email (formerly ZeptoMail): authenticated SMTP, port 587, mandatory STARTTLS, approved regional endpoint. Zoho Mail business mailboxes are excluded. No provider callback scheme or correlation identifier is assumed; each needs evidence from the actual account. Credentials alone never activate a mode.

### 3.6 Accountability, constraints and assessment

These ports are defined by Mailer as their consumer. Audit, Privacy, Legal Compliance, Content Security and the procedure owner keep their own authority; the host or their published adapters implement the ports ([§7.2](#72-dependencies-and-open-reconciliation)).

```ts
interface MailerAccountabilityPort {
  record(assertion: MailerAuditAssertion): Promise<{ custody: 'accepted' | 'refused' | 'uncertain' | 'unavailable' }>
}
type MailerAuditType = `mailer.${string}`              // the audit types in §7.3
interface MailerAuditAssertion {
  eventId: Uuid; type: MailerAuditType; version: 1; action: string
  phase: 'intent' | 'outcome'; outcome: 'succeeded' | 'rejected' | 'failed' | 'unknown'
  scope: MailerScope; actorId: Uuid | null; executorId: Uuid | null
  resource: { kind: MailerResource['kind']; id: string }
  occurredAt: string; observedAt: string; correlationId?: string; policyRevision?: string
}
interface MailerConstraintsPort {
  evaluateSend(input: { scope: MailerScope; purpose: string; source: SourceRef; recipient: string; mode: Mode }):
    Promise<{ outcome: 'allow' | 'deny' | 'unavailable'; revision: string; validUntil: string }>
  evaluateDisposition(input: { scope: MailerScope; dispatchId: Uuid; early: boolean }):
    Promise<{ outcome: 'allow' | 'hold' | 'deny' | 'unavailable'; revision: string; validUntil: string }>
}
interface MailerAssessmentPort {
  assess(input: { sha256: string; mediaType: string; bytes: Uint8Array; purpose: string }):
    Promise<{ outcome: 'clean' | 'refused' | 'unavailable'; assessmentRef: string; validUntil: string }>
}
interface MailerProceduresPort {
  verify(input: { caller: MailerCaller; operation: string; resourceId: string; reference: string }):
    Promise<{ satisfied: boolean; validUntil: string }>
}
```

Only `custody: 'accepted'` satisfies a compulsory intent receipt. An intent receipt does not prove the operation succeeded; the outcome is recorded separately, and stays in the outbox with accountability shown as pending if custody is unavailable. Logging never substitutes for it. In synthetic mode a fixture may implement `constraints` and `assessment`, with synthetic data only; live modes refuse a fixture.

### 3.7 Provider evidence, event delivery and diagnostics

```ts
type EvidenceKind = 'provider-accepted' | 'provider-rejected' | 'reported-delivered' | 'bounced' | 'complained'
type MailerEvidenceVerifier = (input: { route: string; headers: Readonly<Record<string, string>>; body: Uint8Array }) =>
  Promise<{ scope: MailerScope; dispatchId: Uuid; attempt: number; providerEventId: string
            kind: EvidenceKind; permanent?: boolean; sourceAt?: string } | undefined>
interface MailerDiagnostic { code: string; severity: 'info' | 'warning' | 'error' | 'critical'; fields: Readonly<Record<string, string | number>> }
deliver?(event: MailerEvent): Promise<boolean>         // true only after independent durable custody
```

The verifier authenticates exact raw bytes before parsing claims and returns nothing it cannot prove. `createSignedEvidenceVerifier` ([§8.3](#83-signed-evidence-bridge)) serves an already authenticated adapter; it is not a provider webhook.

### 3.8 Database and keys

`database` is `DatabaseOptions` from [§8.1](#81-composition-and-exports): a `pg`-compatible pool, schema, least-privilege runtime role, 32-byte AES-256-GCM encryption key and its identifier, previous keys during rotation, and a separate stable 32-byte identity key for keyed digests. Keys come from server-side secret management. Composition verifies the role and the active key; row-level security is additional containment. Migration credentials are never given to the runtime.

## 4. Client and server functions

All functions are server-side and asynchronous, take the trusted request context first, and authorise before selecting or changing anything. There are no client functions: browsers use the HTTP API ([§4.6](#46-http-api)).

### 4.1 Instruction

```ts
interface MailInstruction {
  sender: string                     // approved mailbox
  recipient: string                  // exactly one
  replyTo?: string                   // only where the sender policy permits
  subject: string                    // 1–255 characters, no line breaks or controls
  content: ContentInput
  attachments?: readonly AttachmentRef[]               // at most 10
  purpose: string                    // registered purpose
  source: SourceRef
  idempotencyKey: string             // stable, never a credential
  expiresAt: string                  // UTC, in the future
  priority?: 'routine' | 'urgent'    // default routine; never bypasses quota
}
interface SourceRef { owner: string; resource: string; version: string }
type ContentInput =
  | { kind: 'reference'; owner: string; id: string; revision: string; sha256: string; locale: string; htmlId?: string }
  | { kind: 'inline'; owner: string; locale: string; text: string; html?: string }
interface ContentRef { owner: string; id: string; revision: string; sha256: string; locale: string }
interface AttachmentRef extends Omit<ContentRef, 'locale'> {
  filename: string                   // at most 128 characters, no path or controls
  mediaType: string; byteLength: number; assessmentRef?: string
}
```

Validation:

- Each address is at most 254 UTF-8 bytes, with no controls or line breaks. Domains are canonicalised with IDNA. Local-part case is preserved; suppression compares case-folded. Aliases and plus addresses are not treated as equal. An internationalised local part needs a route with SMTPUTF8, and is never transliterated.
- One dispatch has one recipient. There is no CC, BCC, raw MIME or caller-supplied header.
- A plain-text body is mandatory and non-empty; HTML is optional and already rendered and approved.
- Opaque identifiers, tokens and references are 1–128 characters from letters, digits, `.`, `_` and `-`, and carry no personal or secret data.
- Inline content is transient custody, not content ownership: it is bounded by the text and HTML limits, encrypted, and purged when the dispatch is terminal and no reconciliation or hold needs it.

### 4.2 Operations

```ts
interface DispatchSummary {
  id: Uuid; revision: number; mode: Mode; deliveryMode: 'durable' | 'direct'; state: DispatchState
  risk?: 'routine' | 'high' | 'critical'; attempts: number; nextAt: string | null; expiresAt: string
  error?: MailerPublicCode
  evidence: 'none' | 'accepted' | 'reported-delivered' | 'bounced' | 'complained' | 'disputed'
  observedAt: string
}
interface DispatchDetail extends DispatchSummary { purpose: string; source: SourceRef; route?: string; policyRevision: string }
interface CommandInput { id: Uuid; revision: number; reason: string; commandId?: Uuid; procedureRef?: string }
interface CommandReceipt { id: string; revision: number; state: string; outcome: 'applied' | 'unchanged' | 'unknown'; affected?: number; at: string }
interface Page<T> { items: readonly T[]; nextCursor: string | null; asOf: string; coverage: 'complete' | 'partial'; truncated: boolean }
interface ListQuery {
  cursor?: string; limit?: number                      // default 50, maximum 100
  state?: DispatchState; route?: string; purpose?: string; sourceId?: string
  from?: string; to?: string; deliveryMode?: 'durable' | 'direct'; risk?: DispatchSummary['risk']; evidence?: DispatchSummary['evidence']
}

interface MailerService<E> {
  submitMail(ctx: E, instruction: MailInstruction): Promise<DispatchSummary>
  sendDirect(ctx: E, instruction: MailInstruction): Promise<DispatchSummary>
  getDispatch(ctx: E, id: Uuid): Promise<DispatchDetail>
  listDispatches(ctx: E, query?: ListQuery): Promise<Page<DispatchSummary>>
  listFailures(ctx: E, query?: ListQuery): Promise<Page<DispatchSummary>>
  getAttemptHistory(ctx: E, id: Uuid, cursor?: string): Promise<Page<AttemptView>>
  getProviderEvidence(ctx: E, id: Uuid, cursor?: string): Promise<Page<EvidenceView>>
  getRecoveryCase(ctx: E, id: Uuid): Promise<RecoveryView | null>

  cancelPendingDispatch(ctx: E, input: CommandInput): Promise<CommandReceipt>
  retryDispatch(ctx: E, input: CommandInput): Promise<CommandReceipt>
  recoverInterruptedAttempt(ctx: E, input: CommandInput & { quiescenceRef: string }): Promise<CommandReceipt>
  reconcileAttempt(ctx: E, input: CommandInput): Promise<CommandReceipt>
  closeUnresolved(ctx: E, input: CommandInput & { dispositionRef: string }): Promise<CommandReceipt>

  getTransportReadiness(ctx: E, route?: string): Promise<readonly RouteReadiness[]>
  getRouteControl(ctx: E, route: string): Promise<{ revision: number; paused: boolean }>
  getCircuitStatus(ctx: E, route: string): Promise<{ failures: number; openUntil: string | null }>
  pauseTransportRoute(ctx: E, input: { route: string; revision: number; reason: string; procedureRef?: string }): Promise<CommandReceipt>
  resumeTransportRoute(ctx: E, input: { route: string; revision: number; reason: string; procedureRef?: string }): Promise<CommandReceipt>
  getSuppressionControl(ctx: E, input: { recipient: string; purpose: string }): Promise<SuppressionView>
  applySuppression(ctx: E, input: SuppressionCommand & { class: 'operator' | 'external'; expiresAt?: string }): Promise<CommandReceipt>
  releaseSuppression(ctx: E, input: SuppressionCommand & { evidenceRef: string }): Promise<CommandReceipt>

  getRetentionStatus(ctx: E, id: Uuid): Promise<RetentionStatus>
  getLegalHold(ctx: E, id: Uuid): Promise<{ revision: number; held: boolean }>
  setLegalHold(ctx: E, input: CommandInput & { held: boolean; authorityRef: string }): Promise<CommandReceipt>
  eraseDispatch(ctx: E, input: CommandInput): Promise<RetentionReceipt>
  getErasureStatus(ctx: E, id: Uuid): Promise<{ id: Uuid; state: 'erased'; erasedAt: string }>
  exportDispatchEvidence(ctx: E, input: ExportQuery): Promise<ExportPage>
  getReportSummary(ctx: E, query: ReportQuery): Promise<ReportSummary>
  recordProviderEvidence(input: { route: string; headers: Readonly<Record<string, string>>; body: Uint8Array }):
    Promise<{ id: Uuid; revision: number; replayed: boolean }>

  // Workers
  listDue(ctx: E, limit?: number): Promise<readonly DispatchSummary[]>
  dispatchPending(ctx: E, id: Uuid, revision: number): Promise<DispatchSummary>
  listRetentionDue(ctx: E, limit?: number): Promise<readonly Uuid[]>
  expireRetention(ctx: E, input: CommandInput): Promise<RetentionReceipt>
  relay(ctx: E, limit?: number): Promise<number>       // events taken into custody
  maintainControls(ctx: E, limit?: number): Promise<{ removed: number; remaining: boolean }>
  pruneQuota(ctx: E): Promise<number>
  rotateEncryptionKeys(ctx: E, limit?: number, reason?: string): Promise<{ rotated: number; remaining: boolean }>

  readonly privacy?: PrivacyBinding.PrivacyNoticePort  // §4.9
  readonly tasks: readonly { name: string; every: number; run(ctx: E): Promise<void> }[]
  shutdown(): Promise<void>
}

interface AttemptView { number: number; route: string; policyRevision: string; startedAt: string; endedAt: string | null; result: SubmitResult['kind'] | null; error?: MailerPublicCode }
interface EvidenceView { id: Uuid; attempt: number; route: string; kind: EvidenceKind; revision: number; sourceAt?: string; observedAt: string }
interface RecoveryView { revision: number; status: 'open' | 'resolved' | 'closed-unresolved'; reason: string; openedAt: string; resolvedAt?: string }
interface RouteReadiness { route: string; mode: Mode; status: 'ready' | 'paused' | 'degraded' | 'unknown' | 'unavailable'; reachability: 'transport-reachable' | 'unavailable'; approvedUntil: string | null; observedAt: string; reasons: readonly string[] }
interface SuppressionCommand { recipient: string; purpose: string | '*'; revision: number; reason: string; procedureRef?: string }
interface SuppressionView { revision: number; suppressed: boolean; class?: 'hard-bounce' | 'complaint' | 'operator' | 'external'; effectiveAt?: string; expiresAt?: string }
interface RetentionStatus { id: Uuid; revision: number; retentionUntil: string; hold: boolean }
interface RetentionReceipt { id: Uuid; state: 'erased' | 'held' | 'pending' | 'not-due' | 'blocked' }
interface ExportQuery { query?: ListQuery; fields: readonly (keyof DispatchSummary)[]; purpose: string; format: 'json' | 'csv'; cursor?: string }
interface ExportPage { body: string; watermark: string; nextCursor: string | null; coverage: 'complete' | 'partial' }
interface ReportQuery { from: string; to: string; dimensions?: readonly ('state' | 'route' | 'purpose' | 'risk')[] }
interface ReportSummary {
  from: string; to: string; asOf: string; coverage: 'complete' | 'partial'
  rows: readonly { dimensions: Readonly<Record<string, string>>; measure: string; numerator: number; denominator: number | null }[]
}
```

Reasons match `^[A-Z][A-Z0-9_]{0,63}$`. Free-text evidence stays with its owner. A cursor binds installation, principal, scope, filter and sort, expires after 15 minutes and is rejected after a change of authority. Lists are newest first by creation time then identifier; due work is oldest first. Counts, pages and exports include only what the caller may see. Exports are at most 100 records and 1 MiB a page, never contain content, subjects or addresses, and CSV values cannot execute as spreadsheet formulae. Report cohorts below five are suppressed unless the caller may see the underlying records. A zero denominator is reported as unavailable (`null`).

### 4.3 State and lifecycle

```ts
type DispatchState = 'queued' | 'attempting' | 'provider-accepted' | 'provider-rejected' | 'retryable'
  | 'outcome-unknown' | 'expired' | 'cancelled' | 'retry-exhausted' | 'policy-blocked' | 'closed-unresolved'
```

| From | To | When |
|---|---|---|
| (none) | `queued` | Admission committed. No provider call yet |
| `queued`, `retryable` | `attempting` | Due, unexpired, authorised; policy, suppression, content and capacity re-checked; claimed by expected revision before any external call |
| `queued`, `retryable` | `expired`, `cancelled`, `policy-blocked` | Deadline, authorised cancellation or definite denial |
| `attempting` | `provider-accepted`, `provider-rejected` | Definite provider answer |
| `attempting` | `retryable` | Definitely not submitted, with time and attempts left |
| `attempting` | `retry-exhausted` | Definitely not submitted, with no budget left, or direct mode |
| `attempting` | `outcome-unknown` | Timeout, lost response, crash or conflicting answer; or recovery of a claim whose worker is proven stopped |
| `outcome-unknown` | `provider-accepted`, `retryable`, `provider-rejected` | Trustworthy correlated evidence, no competing worker; history is kept |
| `outcome-unknown` | `closed-unresolved` | Authorised closure with disposition approval; not a rejection |

- `provider-accepted` is never sent again automatically. `outcome-unknown` is never retried or failed over without proof of non-submission; positive or conflicting evidence forbids retry.
- Later evidence is appended as independent facts and never rewrites attempts. Contradictory facts show as `disputed`; arrival order never causes regression.
- Cancellation, expiry and route pause affect future claims only. Nothing recalls a submission in flight.
- Retry waits grow exponentially from the base delay to the cap, plus 0–20% jitter, within expiry, retry-after and attempt budget.
- A route circuit opens after consecutive transient route failures (not recipient rejections), allows one probe after cooldown and closes on acceptance.
- A confirmed hard bounce suppresses that destination for the permitted purpose within its scope; a complaint blocks non-essential mail for the purpose. Soft bounces do not suppress indefinitely. Releasing a provider hard bounce needs verified correction evidence. Scopes never see each other's addresses.

### 4.4 Direct sending

`sendDirect` is for explicitly approved routine purposes. It needs `mailer:submit_direct` and `mailer:execute_direct`, admits durably with the same checks and evidence, and makes at most one attempt in the call. There is no background dispatch, retry or fallback. A repeat of the identical instruction may claim an original that was never claimed, and can never repeat a possible submission. High and critical purposes use durable mode only.

### 4.5 Idempotency, concurrency, time limits and recovery

- Admission identity is scoped to installation, tenant or installation-service authority, owning group, source owner and idempotency key. The same instruction and mode returns the existing result, after a fresh authority check. A different instruction or mode is `mailer.conflict`. A disposed identity is `mailer.erased_identity`, never a new send.
- A result is returned only after its transaction commits. After a lost connection or a timeout, repeat the identical call or query it; never create a new key to resend.
- Mutations use revision compare-and-set. A stale revision is `mailer.stale_revision`. Replaying a command with the same `commandId` and input returns its receipt; a different input is refused.
- Claims are exclusive and fenced across replicas. The worker lease is 120 s, renewed within 30 s. A lapsed lease shows interruption, not permission to resend.
- A crash after provider acceptance and before commit leaves `outcome-unknown`. If an outcome cannot be stored, the worker stops, readiness degrades and the claim is recovered, not replayed.
- External network effects are not part of any database transaction. Mailer never reverses a committed source transaction.
- Restore disables sending until claimed, accepted and unknown attempts and outbox custody are reconciled and restrictions and erasures are reapplied.

### 4.6 HTTP API

Enabled by `http: true`, under `/api/mailer/v1`. Mailer owns validation, permission, procedure and error mapping; the host or API Gateway owns registration, authentication middleware, CSRF protection for browser mutation and request limits. Direct typed calls and HTTP enforce the same rules.

| Method and path | Operation | Permission |
|---|---|---|
| POST `/dispatches` | `submitMail` | `submit` |
| POST `/direct` | `sendDirect` | `submit_direct`, `execute_direct` |
| GET `/dispatches`, `/failures` | `listDispatches`, `listFailures` | `read` |
| GET `/dispatches/{id}` | `getDispatch` | `read` |
| GET `/dispatches/{id}/attempts`, `/evidence`, `/recovery` | history, evidence, recovery case | `evidence_read` |
| POST `/dispatches/{id}/cancel` | `cancelPendingDispatch` | `cancel` |
| POST `/dispatches/{id}/retry` | `retryDispatch` | `retry` |
| POST `/dispatches/{id}/recover`, `/reconcile` | recover, reconcile | `reconcile` |
| POST `/dispatches/{id}/close-unresolved` | `closeUnresolved` | `reconcile`, `retention` |
| GET `/readiness` | `getTransportReadiness` | `status` |
| GET `/routes/{route}` | route control and circuit | `status` |
| POST `/routes/{route}/pause`, `/resume` | route control | `route_control` |
| POST `/suppressions/lookup` | `getSuppressionControl` | `suppression_read` |
| POST `/suppressions`, `/suppressions/release` | apply, release | `suppression_control` |
| GET `/dispatches/{id}/retention` | retention and hold status | `retention_read` |
| POST `/dispatches/{id}/hold` | `setLegalHold` | `hold_control` |
| POST `/dispatches/{id}/erase` | `eraseDispatch` | `retention` |
| GET `/erasure/{id}` | `getErasureStatus` | `retention_read` |
| POST `/exports` | `exportDispatchEvidence` | `export` |
| GET `/summary` | `getReportSummary` | `report_read` |
| POST `/provider/{route}/evidence` | `recordProviderEvidence` | authenticated provider callback, not a user session |

Workers, key rotation, activation and migration have no HTTP route. Addresses never appear in a URL. Request metadata is at most 64 KiB and a callback 16 KiB; raw attachments are not accepted. Responses are `private, no-store`. Status codes: 202 durable admission; 200 existing or completed; 400 invalid; 401; 403; 404 for absent or hidden; 409 conflict, state or erased identity; 429 with `Retry-After`; 503 unavailable or capacity; 500 unexpected. Errors use RFC 9457 with the public code, message key, outcome and correlation. An HTTP status never states whether mail was submitted.

### 4.7 Mail port for producing capabilities

Capabilities that need to send a message declare a small send port of their own. `createMailPort` satisfies that shape over a composed Mailer. The content owner supplies the rendering; Mailer holds no template.

```ts
interface MailPort {
  send(request: { to: string; template: string; data: object }):
    Promise<{ receiptId: string; state: 'accepted' | 'rejected' }>
}
declare function createMailPort<E>(options: {
  mailer: MailerService<E>
  context(request: { template: string; data: object }): Promise<E>
  templates: Readonly<Record<string, { purpose: string; sender: string; priority?: 'routine' | 'urgent' }>>
  source: { owner: string; version: string }           // version of the rendering binding
  render(request: { template: string; data: object }): Promise<{ subject: string; text: string; html?: string; locale: string; expiresAt: string }>
}): MailPort
```

- The idempotency key is `data.deliveryId` when present, otherwise a keyed digest of `{ to, template, data }`. Replay is matched on `{ to, template, data, source.version }` before rendering again, so a later rendering time does not conflict. The same key with different input throws `mailer.conflict`.
- `accepted` means Mailer committed durable custody (or the provider already accepted); it does not mean delivery. `receiptId` is the dispatch identifier.
- `rejected` means a definite refusal: invalid, unknown template, denied or suppressed. Unavailability and uncertainty throw a `MailerError`; the producer may retry the same request.
- Rendered content and `data` may hold codes or action links. They are held only as encrypted inline content, purged at a terminal state and never logged.

This binds Authentication's mail port and Profile's version 3 send port without change to either. Other producer shapes need their own adapter.

### 4.8 Events

```ts
interface MailerEvent {
  id: Uuid; schemaVersion: 2; installationId: Uuid; scope: MailerScope
  dispatchId?: Uuid; sourceRef?: string; stream: 'dispatch' | 'provider-evidence' | 'control'; revision: number
  kind: 'MailDispatchAccepted' | 'MailAttemptRecorded' | 'MailProviderAccepted' | 'MailTransportRejected'
    | 'MailRetryScheduled' | 'MailDispatchExpired' | 'MailDispatchCancelled' | 'MailDispatchBlocked' | 'MailRetryExhausted'
    | 'MailReconciliationRequired' | 'MailReconciliationResolved' | 'MailDeliveryReportRecorded'
    | 'MailRouteControlChanged' | 'MailSuppressionChanged' | 'MailRetentionDisposition'
  occurredAt: string; observedAt: string; correlationId?: string
  route?: string; state?: DispatchState; attempt?: number; evidenceKind?: EvidenceKind; reason?: string
}
```

Events are written with the state they describe and delivered at least once by `relay`. Deduplicate on installation, scope and event id; order by revision within a stream; there is no global order. Fill gaps by querying. Events carry no addresses, subject, content, destination digest, credentials or provider text. Delivery is retried until custody or an authorised preservation decision. A Message Queue host implements `deliver` with that capability's source handoff; the outbox stays Mailer's.

### 4.9 Privacy notice binding

Direct mail is an optional channel that Privacy may select for its notices. Mailer is the provider: the binding projects Privacy's notice port onto `submitMail` and `getDispatch`. It adds no template, recipient directory or routing, and Mailer has no dependency on Privacy.

```ts
interface MailerPrivacyBinding<E> {
  context(c: PrivacyBinding.Authority): Promise<E | undefined>        // re-established caller; the value passed in is not a credential
  prepare(c: PrivacyBinding.Authority, x: PrivacyBinding.NoticeIntent):
    Promise<Omit<MailInstruction, 'idempotencyKey'> | undefined>      // from designated source, contact and template owners
}
```

A host supplies it as `privacy` on the composition, and the service then has `privacy: PrivacyBinding.PrivacyNoticePort`; without it the facet is absent. For each call the binding checks the registered caller or workload, purpose, scope, resource, revision and expiry. `prepare` returns the authoritative address, approved sender, approved content and locale, purpose, source and expiry, never an address taken from a client. `NoticeIntent.key` is the idempotency key. A Privacy `installation` scope maps to Mailer's installation-service scope with the authority registered for the binding.

```ts
export namespace PrivacyBinding {
  export type Identifier = string
  export type Instant = string
  export type Scope = { installationId: Identifier; kind: 'installation' }
    | { installationId: Identifier; kind: 'tenant'; tenantId: Identifier; ownerGroupId: Identifier }
  export type SourceRef = { owner: string; type: string; id: Identifier; scope: Scope; revision?: string }
  export type Authority = { scope: Scope; controller: SourceRef; actor: SourceRef;
    purpose: string; assurance?: SourceRef; correlationId: Identifier; deadline: Instant;
    kind: 'person'|'representative'|'guest'|'workload'|'public-intake'; proof?: SourceRef }
  export type ExternalResult<T> = { status:'verified'; value:T; source:SourceRef;
    observedAt:Instant; validUntil:Instant; revision:string } |
    { status:'refused'|'unknown'|'unavailable'; code:string }
  export type NoticeIntent = {key:string; recipient:SourceRef; template:SourceRef; target:SourceRef; expiresAt:Instant; locale:string}
  export type NoticeStatus = {attempt:SourceRef; state:'accepted'|'delivered'|'pending'|'failed'|'unknown'; evidence?:SourceRef}
  export interface PrivacyNoticePort {
    request(c:Authority, x:NoticeIntent):Promise<ExternalResult<NoticeStatus>>
    status(c:Authority, attempt:SourceRef):Promise<ExternalResult<NoticeStatus>>
  }
}
```

`request` submits, or re-reads the existing dispatch under the same key; it never resends blindly. `status` reads the dispatch named by `attempt` (`owner: 'mailer'`, `type: 'dispatch'`).

| Dispatch state or evidence | `NoticeStatus.state` |
|---|---|
| `queued`, `attempting`, `retryable` | `pending` |
| `provider-accepted` | `accepted` |
| Verified `reported-delivered` | `delivered`, never human receipt |
| `provider-rejected`, `retry-exhausted`, `expired`, `cancelled`, `policy-blocked`, or a verified bounce | `failed` |
| `outcome-unknown`, `closed-unresolved`, or disputed evidence | `unknown` |

A verified result states only the observed provider fact, with the dispatch as `source`, its revision, and a validity limit. Denial is `refused`, a missing dependency `unavailable` and an unestablished effect `unknown`; an expired, incomplete or contradictory result never supports a positive use. Live use needs the same provider, suppression, transfer, retention and privacy constraints as any live send.

## 5. Permissions

Names are `mailer:<action>`. `MAILER_PERMISSIONS` exports the registration definitions for Authorisation.

| Action | Permits | Assurance and evidence |
|---|---|---|
| `submit`, `submit_direct`, `execute_direct` | Admission and direct attempt | Eligible service or person |
| `submit_high`, `submit_critical` | High or critical purpose, in addition to the base action | Compulsory intent receipt at admission and at execution |
| `read`, `evidence_read`, `status`, `report_read` | Summaries; attempts and evidence; readiness; aggregates | Field and scope restrictions |
| `execute`, `maintain` | Claims; relay and maintenance | Service principal only |
| `cancel` | Cancel pending work | Attributable reason |
| `retry`, `reconcile` | Retry; recover, reconcile and close | High risk; intent receipt |
| `route_control`, `suppression_read`, `suppression_control` | Route pause; suppression | Mutation is high risk; intent receipt |
| `retention_read`, `retention`, `hold_control`, `export` | Status, disposal, holds, export | Separate grants; intent receipt for mutation and export |
| `key_control` | Key rotation and activation | Critical; approved procedure |

- A person's high-risk action needs phishing-resistant assurance level 2 or higher, authenticated within 15 minutes; a critical action within 5 minutes and any required procedure. A service never manufactures recency.
- Authority is checked again immediately before claim and submission. Revocation stops the next claim. Work under an independently approved service mandate may outlive its creator; personal authority never becomes service authority.
- Membership, hierarchy, title, payment and receipt of an email grant nothing. Cross-tenant and cross-installation access needs separate current grants. Infrastructure access grants no application rights.

## 6. Screens

### 6.1 Operator workspace (target)

One contribution of the `./nuxt` entry. It uses the HTTP API and needs no host callbacks or host-written screens. There is no compose screen or user mailbox.

| Route (under `path`) | Shows and does | Needs |
|---|---|---|
| `/` | Readiness, queue, unknown and failure counts, lag, period filter | `status`, `report_read` |
| `/dispatches` | Filtered, paged list; no recipient search | `read` |
| `/dispatches/:id` | State, evidence timeline, attempts, recovery; cancel, retry, recover, reconcile, close with reason and confirmation | `read`, `evidence_read`, action permissions |
| `/routes` | Sender and domain posture, limits, circuit, pause and resume; secret status only | `status`, `route_control` |
| `/restrictions` | Exact recipient and purpose lookup; add and release | `suppression_read`, `suppression_control` |
| `/retention` | Holds, erasure receipts, bounded export | `retention_read`, `hold_control`, `retention`, `export` |

The workspace shows the active account and tenant, group or installation-service context supplied by the host. Changing context, signing out or revocation clears data and cursors and discards late responses. Loading, empty, stale, unavailable, partial, denied, error and success states are distinct. Provider acceptance shows as "delivery unconfirmed". A mutation is never repeated automatically; a conflict asks for reload. It must meet WCAG 2.2 AA, use Theme Manager's semantic vocabulary and UI's components, and carry no meaning by colour alone. Copy uses keys `mailer.screen.*`, `mailer.action.*`, `mailer.state.*`, `mailer.evidence.*`, `mailer.mode.*`, `mailer.risk.*`, `mailer.health.*`, `mailer.report.*` and the error keys, with complete en-GB, host overrides and per-key fallback. Help topics: `mailer.overview`, `mailer.dispatches`, `mailer.recovery`, `mailer.routes`, `mailer.suppression`, `mailer.retention`, `mailer.security`, `mailer.consumer`, `mailer.errors`.

### 6.2 Version 1 operator component

```ts
import MailerOperator from '@nuxt-layers/mailer/operator'
```

| Property | Type |
|---|---|
| `scopeKey` | `string`; change it when viewer, tenant or authority changes |
| `load` | `() => Promise<{ readiness: 'transport-reachable' \| 'unavailable'; dispatches: { id; revision; state; attempts; nextAt: number; deliveryMode }[] }>` |
| `loadEvidence?` | `(id: string) => Promise<{ id; kind; attempt; observedAt: number; sourceAt?: number }[]>` |
| `cancel?` | `(id: string, revision: number) => Promise<unknown>`; called only after confirmation |
| `formatInstant` | `(epochMs: number) => string` |
| `messages?` | `Partial<Record<string, string>>`, overriding en-GB copy |

It has no events or slots. The host mounts it on an authorised route, imports Theme Manager's presentation vocabulary and `@nuxt-layers/mailer/tailwind.css`, and backs every callback with a protected server endpoint.

## 7. Headless surface

Everything works without screens or HTTP.

### 7.1 Scheduled work

| `tasks` name | Every | Does |
|---|---|---|
| `mailer.due` | 5 s | Claim and send due durable work |
| `mailer.relay` | 10 s | Deliver committed events |
| `mailer.recovery` | 60 s | Expire work and flag stale claims (never resends) |
| `mailer.maintenance` | 1 day | Retention, control history and quota pruning |

`every` is in milliseconds. The host's scheduler or worker runs `run` with a service context. Runs are bounded, safe to overlap across replicas and catch up without sending past expiry. Without execution, durable work stays queued and readiness reports degraded. A direct-only composition may omit scheduling.

### 7.2 Dependencies and open reconciliation

| Counterpart | Direction and information | State of the relationship |
|---|---|---|
| Authentication, Authorisation (IAM) | Consumes principal, standing, assurance and decisions | Member contracts adapted; no canonical single caller and access port |
| Configuration | Consumes effective settings | Published operation adapted by `createConfigurationSettingsPort` |
| Clock, UUID Generator, Error Normalisation | Consumes time, identifiers, safe error projection | Published contracts |
| Cryptographic | Protected state uses its reviewed profiles where they apply | It publishes no keyed digest operation; identity digests use HMAC-SHA-256 |
| Audit | Gives assertions; receives custody status | Mailer port; adapter maps Audit intake receipts and definitions |
| Privacy, Legal Compliance | Consumes send and disposition constraints | Their published facets do not cover Mailer; live use and disposal blocked until compatible |
| Privacy (notices) | Provides `PrivacyNoticePort`; receives notice intent and source-prepared mail | Optional channel; target only ([§4.9](#49-privacy-notice-binding)) |
| Content Security | Gives exact bytes; receives assessment | No published contract; affected live content blocked |
| Message Queue | Gives events | Optional; `deliver` adapter over its source handoff |
| Scheduler | Runs `tasks` | Its published facet does not cover Mailer; a host worker satisfies `tasks` |
| Logging, Observability, Reporting | Gives diagnostics, health and scoped measures | Optional; Reporting owns saved and scheduled reports and its delivery channel shape needs an adapter |
| Authentication, Profile (producers) | Receives send requests | `createMailPort` |
| Booking, Identity, IAM Integration and other producers | Receives send requests | Each needs a content owner and adapter; Identity's invitation port carries no address |
| Notifications | Receives technical outcomes | Optional caller; decides channels and escalation |
| Theme Manager, UI | Presentation vocabulary and components | Only when screens are enabled |
| Help, Localisation, API Gateway, Integrations | Resources, translation, routes, provider connections | Optional |

Mailer has no dependency on a producer. Producers depend on Mailer's published shapes, or keep their own port and let the host bind it.

### 7.3 Information, privacy and security

- Mailer owns its dispatch, attempt, evidence, control, hold, quota, circuit, key-policy, outbox and tombstone records, in its own schema. It reads no other owner's tables, and others use only these operations.
- Every record has an installation and either a tenant with owning group or an installation-service authority. Ownership never moves when a group or tenant is reorganised.
- Envelope, subject, content and provider references are encrypted with authenticated scope; identities and suppression use keyed digests. No plaintext address is kept in control history or tombstones.
- Views, events, logs, metrics and errors carry no addresses, subjects, content, attachment bytes, keys or provider responses. Metrics have no recipient or dispatch labels.
- Defaults: payload purged within 7 days of a terminal state; technical records 90 days after expiry; released controls 90 days; quota counters 24 hours; tombstones 366 days. Active or unknown work is not disposed of. Holds and unavailable authority block disposal. Erasure returns a receipt and cannot certify deletion by providers, backups, Audit or a queue.
- Source and Legal Compliance decide lawful basis. There is no campaign or unsolicited marketing mode, and the transactional route refuses marketing.
- Key rotation: stage the new key, `activateMailerEncryptionKey` with the migration role, restart with the new active and old previous keys, run `rotateEncryptionKeys` for every scope, verify recovery, then retire the old key. Identifiers are never reused. The identity key is not rotated by this process.
- Threats Mailer must resist include header injection, server-side request forgery, open relay, malicious attachments, forged or replayed callbacks, enumeration, resource exhaustion and cross-scope access.

Diagnostic codes are `mailer.` followed by `admission_rejected`, `claim_failed`, `provider_temporary`, `provider_rejected`, `outcome_unknown`, `retry_scheduled`, `circuit_open`, `route_unavailable`, `quota_exceeded`, `callback_rejected`, `evidence_conflict`, `storage_failure`, `policy_unavailable`, `clock_unavailable`, `audit_gap`, `outbox_lag`, `retention_blocked`, `key_failure`, `startup`, `shutdown` or `recovery_failure`. Audit types are `mailer.` followed by `admission`, `submission`, `cancellation`, `access_denied`, `evidence_rejected`, `suppression_bypass_denied`, `environment_denied`, `retry`, `recovery`, `reconciliation`, `route_change`, `suppression_change`, `hold_change`, `retention_disposition`, `export`, `key_activation`, `key_rotation`, `policy_exception` or `accountability_gap`.

### 7.4 Errors and test doubles

```ts
class MailerError extends Error {
  readonly code: string               // version 1: MAIL_*
  readonly publicCode: MailerPublicCode
  readonly messageKey: string         // same as publicCode
  readonly outcome: 'rejected' | 'failed' | 'not_committed' | 'unknown'
  readonly retry: 'no' | 'conditional'
  readonly retryAfterMs?: number
}
type MailerPublicCode = `mailer.${string}`             // the codes in the table below
declare const mailerErrorCatalogue: Catalogue          // Error Normalisation catalogue
declare function createMailerTestPorts(options?: MailerTestOptions): MailerTestPorts   // test process only
```

| Public code (`mailer.`) | Outcome and retry |
|---|---|
| `invalid_instruction`, `invalid_address`, `invalid_content`, `limit_exceeded`, `unsupported_capability` | Rejected; correct the input |
| `unauthenticated`, `forbidden`, `assurance_required`, `procedure_required` | Rejected until valid authority |
| `not_found` | Rejected; absent and hidden look the same |
| `conflict`, `stale_revision`, `invalid_state`, `erased_identity` | Rejected; refresh where useful, never resend erased |
| `policy_blocked`, `suppressed`, `content_unapproved`, `environment_denied` | Rejected before submission; never override |
| `policy_unavailable`, `clock_unavailable`, `audit_unavailable`, `content_unavailable`, `storage_unavailable`, `route_unavailable`, `key_policy` | Not committed, or unknown if a claim exists; retry after recovery |
| `quota`, `capacity`, `circuit_open` | Rejected or deferred before sending; safe retry time |
| `provider_rejected` | Failed; no |
| `provider_temporary`, `retry_exhausted`, `expired` | Failed; only an eligible durable dispatch retries |
| `outcome_unknown`, `quiescence_unproven`, `evidence_conflict` | Unknown; reconcile, never resend blindly |
| `evidence_invalid`, `evidence_replay_conflict` | Rejected; correct the adapter |
| `hold_active`, `disposition_blocked` | Rejected or pending until a lawful decision |
| `internal`, `unclassified` | Unknown unless established; look up before acting |

`MAIL_*` input codes map to these families; an unmapped code is `mailer.unclassified`. Raw provider replies, stacks, addresses, paths and credentials are never returned.

```ts
interface MailerTestOptions { now?: string; caller?: MailerCaller; outcomes?: readonly SubmitResult[] }
type MailerTestPorts = Omit<MailerComposition<unknown>, 'contractVersion' | 'database'> & {
  sent: OutboundMessage[]; events: MailerEvent[]; advance(ms: number): void
}
```

`createMailerTestPorts` returns in-memory fakes of every port for testing a composition with a test database. A consumer mocking Mailer itself must model: admission returning `queued` before any send; idempotent replay; conflict; each terminal state including `outcome-unknown`; suppression and quota refusals; unavailability; and events arriving more than once and out of order. A mock that reports delivery from acceptance, or invents success for an unavailable port, is wrong. Test substitutes are refused outside `NODE_ENV=test`.

### 7.5 Acceptance requirements

An implementation conforms only when evidence shows:

1. Every operation, state transition, permission, setting, limit, error, event, port, route and screen here, with enabled and absent optional parts.
2. An independent TypeScript consumer composes from this document within 50 lines, with no Nuxt or browser dependency for the core; missing required ports refuse.
3. With real PostgreSQL and isolated Mailpit, a repeated instruction gives one dispatch and one intentional send; nothing leaves the isolated network.
4. Concurrency, crash, lost response, stale claim, restart, shutdown and failover never cause a blind resend.
5. No cross-tenant, cross-group, cross-installation or field access, including through identifiers, cursors, counts, exports, callbacks and receipts.
6. At 10,000 retained dispatches per tenant, 10 tenants and 20 concurrent callers: p95 admission at most 250 ms and query at most 300 ms, excluding external approval; 10 admissions and 5 submissions per second for 15 minutes with p95 due-to-claim at most 10 s.
7. Version 1 consumers keep working, and a schema 2 store upgrades without loss.
8. Live activation is separately authorised, with real provider evidence, verified sender DNS, STARTTLS and certificate checks, and allowlist and negative cases. A synthetic substitute proves none of this.

Recovery objectives for Mailer data are a restore point at most 24 hours old and recovery within 4 hours, subject to verified provider evidence.

### 7.6 Consumer obligations

- Supply a registered purpose, approved content, a stable idempotency key and a truthful expiry; request one dispatch per recipient.
- Establish lawful basis, recipient choice and abuse limits before asking. A supplied address is not evidence of identity or consent.
- Send after committing the business change. A mail failure never undoes it.
- Treat acceptance as custody, not delivery. Handle `outcome-unknown` without resending under a new key.
- Decide any escalation to another channel. Mailer never sends alternative mail or bypasses suppression.
- Keep identifiers and reasons free of personal and secret data, and never reuse an idempotency key for a different message.

## 8. Version 1 compatibility surface

Implemented by the candidate, synthetic only. Times are UTC epoch milliseconds.

### 8.1 Composition and exports

```ts
class MailerError extends Error { constructor(code: string); readonly code: string }
composeMailer<E>(options: Composition<E>): Promise<MailerV1<E>>
createMailer<E>(ports: Ports<E> & { fixtureMode: true }): MailerCoreV1<E>   // NODE_ENV=test only
runMailerMigrations(pool: SqlPool, schema: string, runtimeRole: string, initialKeyId: string): Promise<void>
activateMailerEncryptionKey(pool: SqlPool, schema: string, expectedId: string, nextId: string): Promise<void>
createSignedEvidenceVerifier(options: { keys: readonly EvidenceKey[]; now: () => number; maxSkewMs?: number })
createIamMailerPorts({ getAuthenticatedPrincipal, tenantFor, resourceFor, authorise })
createConfigurationEligibility({ getConfiguration, keys, approveRead, project, approvePurpose })

interface SqlClient {
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>
  release(error?: Error | boolean): void
}
interface SqlPool { connect(): Promise<SqlClient> }    // a pg Pool satisfies it
interface DatabaseOptions {
  pool: SqlPool; schema: string; runtimeRole: string
  encryptionKey: Uint8Array; encryptionKeyId: string
  previousEncryptionKeys?: Readonly<Record<string, Uint8Array>>
  identityKey: Uint8Array
}
interface SmtpOptions {
  route: string; host: string; port: number
  mode: 'synthetic-desktop' | 'authenticated-tls'
  implicitTls?: boolean; auth?: { user: string; pass: string }
  resolveText(dispatch: Readonly<Dispatch>): Promise<string>
  inspectMailpit?: boolean
}
type Composition<E> = Omit<Ports<E>, 'store' | 'id' | 'submit' | 'reconcile'> & {
  mode: 'synthetic-development'
  database: DatabaseOptions
  transport: SmtpOptions | (Pick<Ports<E>, 'submit' | 'reconcile'> & { synthetic: true; readiness(): Promise<{ state: 'transport-reachable' | 'unavailable' }> })
}
```

Composition refuses `NODE_ENV=production` and any non-synthetic transport (`MAIL_SYNTHETIC_ONLY`). `authenticated-tls` is not a public composition mode.

### 8.2 Types and ports

The version 1 types are exported as follows, and version 2 releases must keep them assignable. `State` is the version 2 `DispatchState` without `closed-unresolved`. `IamPrincipal` is `{ principalId: string; kind: 'person' | 'service'; standing: string; assurance: { level: 'aal1' | 'aal2'; phishingResistant: boolean } }` and `IamResource` is `{ type: string; id: string; owningGroupId: string; creatorPrincipalId?: string | null; attributes?: Readonly<Record<string, string | number | boolean | null>> }`.

```ts
interface Caller { tenantId: string; subjectId: string | null; assurance: unknown }
interface Instruction { sender: string; recipient: string; subject: string; payloadRef: string; purpose: string; source: string; idempotencyKey: string; expiresAt: number }
type DeliveryMode = 'durable' | 'direct'
interface Dispatch { deliveryMode: DeliveryMode; approvedUntil: number; retentionUntil: number; risk: Risk; limits: Limits; id: string; tenant: string; instruction: Instruction; revision: number; state: State; attempts: number; nextAt: number; route?: string; providerRef?: string; policyVersion?: string }
type Risk = 'routine' | 'high' | 'critical'
interface Limits {
  admissionsPerMinute: number; attemptsPerMinute: number; maxParallel: number
  failureThreshold: number; cooldownMs: number
}
interface Policy {
  route: string; version: string; maxAttempts: number; backoffMs: number
  risk: Risk; approvedUntil: number; retentionMs: number; limits: Limits; allowDirect?: boolean
}
type EvidenceKind = 'provider-accepted' | 'provider-rejected' | 'reported-delivered' | 'bounced' | 'complained'
interface VerifiedProviderEvidence {
  tenantId: string; dispatchId: string; route: string; attempt: number
  providerEventId: string; kind: EvidenceKind; sourceAt?: number
}
interface ProviderEvidence {
  id: string; dispatchId: string; route: string; attempt: number; kind: EvidenceKind
  revision: number; sourceAt?: number; observedAt: number
  verification: 'verified-by-host-port'
}
interface Event {
  id: string; tenant: string; dispatchId: string; revision: number
  stream: 'dispatch' | 'provider-evidence'
  state: State; at: number; attempt: number; route?: string; policyVersion?: string
  evidence?: ProviderEvidence; schemaVersion: 1
}
type Result = { kind: 'accepted'; reference: string } | { kind: 'rejected' | 'retryable' | 'unknown' | 'blocked' }
type ControlKind = 'route' | 'recipient'
interface ControlState { revision: number; blocked: boolean }
interface ControlAssertion { tenantId: string; subjectId: string; action: string; resource: string; reason: string; expectedRevision: number; at: number }
interface RetentionDecision { allowed: boolean; hold: boolean; version: string; validUntil: number }
interface RetentionResult { state: 'erased' | 'held' | 'pending' | 'not-due' | 'blocked'; id: string }
interface CircuitStatus { failures: number; openUntil: number }
interface HoldStatus { revision: number; held: boolean }
interface Store {
  // Atomic unique tenant/idempotency insert with event; mismatched instruction must reject.
  insert(record: Dispatch, event: Event): Promise<Dispatch>
  get(tenant: string, id: string): Promise<Dispatch | undefined>
  // Compare-and-swap record and append event atomically; false on conflict.
  transition(previous: Dispatch, next: Dispatch, event: Event): Promise<boolean>
  list(tenant: string, limit: number, failures: boolean): Promise<Dispatch[]>
  history(tenant: string, id: string): Promise<Event[]>
  due(tenant: string, now: number, limit: number): Promise<Dispatch[]>
  getControl(tenant: string, kind: ControlKind, target: string): Promise<ControlState>
  changeControl(tenant: string, kind: ControlKind, target: string, expectedRevision: number, blocked: boolean, assertion: ControlAssertion): Promise<ControlState>
  pendingEvents(tenant: string, limit: number): Promise<Event[]>
  acknowledgeEvent(tenant: string, id: string): Promise<void>
  recordEvidence(evidence: VerifiedProviderEvidence, observedAt: number): Promise<ProviderEvidence>
  getEvidence(tenant: string, dispatchId: string): Promise<ProviderEvidence[]>
  getHold(tenant: string, id: string): Promise<HoldStatus>
  changeHold(tenant: string, id: string, expected: number, held: boolean, assertion: ControlAssertion): Promise<HoldStatus>
  retentionDue(tenant: string, now: number, limit: number): Promise<Dispatch[]>
  erase(tenant: string, id: string, expected: number, now: number, early: boolean, assertion: ControlAssertion, validUntil: number): Promise<RetentionResult>
  rotateKeys(tenant: string, limit: number): Promise<{ rotated: number; remaining: boolean }>
  circuit(tenant: string, route: string): Promise<CircuitStatus>
  pruneQuota(tenant: string, now: number): Promise<number>
  getErasure(tenant: string,id: string): Promise<{ erasedAt: number } | undefined>
  evidenceOutcome(tenant: string,id: string,attempt: number): Promise<Result>
}
interface Ports<E> {
  resolveCaller(context: E): Promise<Caller | undefined>
  decide(caller: Caller, action: string, resource: string): Promise<{ allowed: boolean; reason: string }>
  // Must enforce sender, suppression, purpose, content approval, quotas and compulsory audit.
  eligibility(caller: Caller, instruction: Instruction): Promise<Policy | undefined>
  store: Store
  now(): number
  id(): string
  submit(route: string, dispatch: Readonly<Dispatch>): Promise<Result>
  // Only authenticated, correlated evidence can establish definitive non-submission.
  reconcile(dispatch: Readonly<Dispatch>): Promise<Result>
  // True only when the prior worker is known stopped and cannot still submit.
  confirmQuiescent?(dispatch: Readonly<Dispatch>): Promise<boolean>
  publish?(event: Readonly<Event>): Promise<boolean>
  // Independent compulsory control-evidence receipt, not a diagnostic log.
  captureControl?(assertion: Readonly<ControlAssertion>): Promise<boolean>
  // Must authenticate provider, verify signatures and bind evidence to a known submission attempt.
  verifyProviderEvidence?(input: unknown): Promise<VerifiedProviderEvidence | undefined>
  // Authoritative Privacy/Legal decision at disposal time; absence, hold or stale decision blocks.
  retentionDecision?(caller: Caller, dispatch: Readonly<Dispatch>, early: boolean): Promise<RetentionDecision | undefined>
}
```

| Port | Obligation |
|---|---|
| `resolveCaller(ctx)`, `decide(caller, action, resource)` | Trusted context; anything missing or ambiguous denies |
| `eligibility(caller, instruction) → Policy \| undefined` | Establishes purpose, sender, content approval, preferences and risk; `approvedUntil` in the future |
| `now()` | Trusted epoch milliseconds |
| `publish?(event) → boolean` | `true` only after durable custody |
| `confirmQuiescent?(dispatch) → boolean` | `true` only if the old worker cannot still submit |
| `captureControl?(assertion) → boolean` | Required for privileged and high-risk actions; `true` only on an independent receipt |
| `retentionDecision?(caller, dispatch, early)` | `{ allowed, hold, version, validUntil }`; required for disposal |
| `verifyProviderEvidence?(input)` | Returns only authenticated, correlated evidence |

Actions passed to `decide`, with `mailer.` prefix: `submit`, `submit-direct`, `submit-high`, `submit-critical`, `execute`, `execute-direct`, `execute-high`, `execute-critical`, `read`, `list`, `list-due`, `cancel`, `reconcile`, `pause-route`, `resume-route`, `read-route`, `read-suppression`, `suppress`, `read-erasure`, `read-retention`, `read-hold`, `place-hold`, `release-hold`, `list-retention`, `retention`, `erase`, `rotate-keys`, `prune-quota`, `relay`, `publish`, `readiness`. Control assertions also use `mailer.recover-interrupted`.

`createIamMailerPorts` passes these to Authorisation with a `mailer:` prefix and the hyphenated action. Current Authorisation permission names require snake_case actions, so this bridge serves hosts on an Authorisation version that accepts them; new compositions use version 2.

### 8.3 Signed evidence bridge

`EvidenceKey { keyId; tenantId; route; secret /* 32 bytes, unique */ }`; input `{ keyId; timestamp /* decimal ms */; signature /* lowercase hex */; body: Uint8Array /* at most 16 KiB */ }`. The signature is HMAC-SHA-256 over `mailer-evidence-v1\n<keyId>\n<timestamp>\n` followed by the exact body. Skew is at most 5 minutes. The body is JSON with `schemaVersion: 1`, the verified evidence fields and `messageId`, the hex SHA-256 of `JSON.stringify([tenantId, dispatchId, attempt])` followed by `@mailer.invalid`.

### 8.4 Service methods

`MailerV1<E>` and `MailerCoreV1<E>` name the object each factory returns; they are descriptive names, not exports. `composeMailer` adds `getTransportReadiness` to the core methods. Every method takes `ctx` first except `recordProviderEvidence(input)`. List limits default to 50, range 1–100.

`submitMail(instruction)`, `sendDirect(instruction)`, `getDispatch(id)`, `listDispatches(limit)`, `listFailures(limit)`, `listDue(limit)`, `getAttemptHistory(id) → Event[]`, `getProviderEvidence(id)`, `recordProviderEvidence(input) → { id, revision }`, `dispatchPending(id, revision)`, `cancelPendingDispatch(id, revision)`, `recoverInterruptedAttempt(id, revision, reason)`, `reconcileAttempt(id, revision, reason)`, `getRouteControl(route)`, `getCircuitStatus(route)`, `pauseTransportRoute(route, revision, reason)`, `resumeTransportRoute(route, revision, reason)`, `getSuppressionControl(recipient)`, `applySuppression(recipient, revision, reason)`, `getRetentionStatus(id) → { id, revision, retentionUntil, hold: HoldStatus }`, `getLegalHold(id)`, `setLegalHold(id, holdRevision, held, reason)`, `listRetentionDue(limit)`, `expireRetention(id, revision, reason)`, `eraseDispatch(id, revision, reason)`, `getErasureStatus(id) → { id, state: 'erased', erasedAt }`, `rotateEncryptionKeys(limit = 50, reason = 'KEY_ROTATION')`, `pruneQuota()`, `relay(limit) → number`, `getTransportReadiness() → { state }`.

Dispatch summaries are `{ id, revision, state, attempts, nextAt, deliveryMode }`.

### 8.5 Version 1 bounds and errors

`payloadRef` names approved plain text of at most 256 KiB. Route and version identifiers are 1–128 characters. Attempts 1–20; base delay 1 s–24 h; retention 1 min–366 days; expiry at most 366 days ahead; evidence 256 facts per dispatch.

Codes: `MAIL_ALLOWED`, `MAIL_AUDIT_REQUIRED`, `MAIL_BLOCKED`, `MAIL_CAPACITY`, `MAIL_CIRCUIT_OPEN`, `MAIL_CLOCK`, `MAIL_CONFLICT`, `MAIL_DATABASE_CONFIG`, `MAIL_DATABASE_ROLE`, `MAIL_DENIED`, `MAIL_ERASED`, `MAIL_EVIDENCE_CONFIG`, `MAIL_EVIDENCE_CONFLICT`, `MAIL_EVIDENCE_DENIED`, `MAIL_EXPIRED`, `MAIL_FIXTURE_FORBIDDEN`, `MAIL_IDEMPOTENCY_CONFLICT`, `MAIL_INVALID`, `MAIL_INVALID_ID`, `MAIL_KEY_POLICY`, `MAIL_MODE`, `MAIL_NOT_DUE`, `MAIL_NOT_FOUND`, `MAIL_POLICY_CONFIG`, `MAIL_QUOTA`, `MAIL_RELAY_UNAVAILABLE`, `MAIL_ROUTE_CHANGED`, `MAIL_STATE`, `MAIL_STORE_INTEGRITY`, `MAIL_STORE_UNAVAILABLE`, `MAIL_SYNTHETIC_ONLY`, `MAIL_TRANSPORT_CONFIG`.

## 9. You will hit this

- **`provider-accepted` is not delivered.** Only verified evidence says `reported-delivered`, and nothing says read.
- **A timeout is not a failure.** It becomes `outcome-unknown`. Do not send again under a new key.
- **`sendDirect` is not a faster `submitMail`.** One attempt, no retry, routine purposes only.
- **Nothing leaves synthetic mode.** Only `.test` addresses and Mailpit; adding real credentials does not change that.
- **Nothing is sent without a runner.** Durable mail stays queued until `tasks` run.
- **Permission actions differ by version.** `mailer.submit-direct` (version 1) and `mailer:submit_direct` (version 2).
- **Times differ by version.** Epoch milliseconds in version 1; ISO 8601 strings in version 2.
- **Cancellation and pause do not unsend.**
- **Erasure does not reach providers or backups.** Their owners act separately.
- **The keys are yours.** Losing the encryption key loses the payloads; changing the identity key breaks deduplication and suppression.

## UUID Generator dependency binding

Provider: `UUIDGenerator` contract version 1 (`1.0.0-target`), root package `@nuxt-layers/uuid-generator`; consult its root `CONTRACT.md`. This is a required dependency for owned stable identities. The published target is sufficient for implementation and isolated contract substitutes, not proof of installed or operational compatibility.

Use the synchronous `generate-uuid` operation, `generateUuid(version)` with the owner's selected supported version (4 or 7); where no limiting version is specified, the provider default is 7. Accept only `result.ok === true` with the selected or default supported version, RFC variant 2, canonical lowercase `result.value.text` and matching 16-octet bytes; project the text to any existing owner-local ID-only binding. Do not change existing owner-local signatures or pass business context into the UUID library. No new host business service or provider API is implied.

Refuse the affected new allocation or admission using the owner's existing failure result; do not fabricate an identifier or silently fall back. Map `ok: false` or invalid provider output safely at the owner boundary without disclosing raw identifiers or provider exceptions. The record owner enforces scope and atomic uniqueness; retry a confirmed collision only within its bounded policy, never overwrite, and preserve an already allocated identifier on command replay or import. UUID validity does not grant access, prove existence, or establish trusted time. Test-only substitutes reproduce both successful and failed typed results; operational use requires independently accepted compatible revisions.

## Content Security source screening cooperation (compatibility 1)

This additive target binding applies only where the source design mandates screening; no claim of operational availability or new source business API. The source composes Content Security's `@nuxt-layers/content-security/contracts` type-only declarations `SourceInspectionPort`, `Scope`, `Material`, `Grant`, `ContentSecurityService`, `ContentSecurityEvent` and `SourceNotice` (or structurally conforming projections); actual service is injected, not a private or reverse package import. The source registers its scoped grant contribution at composition. `open(c,{scope,material,grant,deadline})` verifies exact owner, revision, bytes, recipient/purpose, authority, applicability and expiry; returns only the authorised bounded immutable stream or failure. `release(c,grant)` revokes/disposes only actual temporary source access, returns confirmed receipt or unknown; no invented remote erasure. Direct ephemeral input cannot promise async reopen unless current qualified immutable custody exists. No normal admission or preview before applicable successful check. Source independently gates both stages using requestAssessment/getEligibility, requires satisfied, complete, current, no indicator and unexpired evidence for exact input; applies its own authorisation, business, moderation and procedure conditions before commitment. Reject changed revision or policy and all stale/unsupported/unknown mandatory checks. Subscribe only to authorised committed assessment/invalidation facts; deduplicate eventId, reconcile sequence gaps via listInvalidations and current query, emit authenticated scope-bound change/deletion/revocation notices and fence immediately. No runtime cycle or private table. Mailer binds exact immutable message content or attachment, including complete constituent manifest and recipient purpose. Only required current exact-byte assessment plus source/mailer authority permits send; no unknown transfer or altered bytes reuse.
