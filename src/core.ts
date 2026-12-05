export type State = 'queued' | 'attempting' | 'provider-accepted' | 'provider-rejected' | 'retryable' | 'outcome-unknown' | 'expired' | 'cancelled' | 'retry-exhausted' | 'policy-blocked'
export interface Caller { tenantId: string; subjectId: string | null; assurance: unknown }
export interface Instruction { sender: string; recipient: string; subject: string; payloadRef: string; purpose: string; source: string; idempotencyKey: string; expiresAt: number }
export type DeliveryMode = 'durable' | 'direct'
export interface Dispatch { deliveryMode: DeliveryMode; approvedUntil: number; retentionUntil: number; risk: Risk; limits: Limits; id: string; tenant: string; instruction: Instruction; revision: number; state: State; attempts: number; nextAt: number; route?: string; providerRef?: string; policyVersion?: string }
export type EvidenceKind = 'provider-accepted' | 'provider-rejected' | 'reported-delivered' | 'bounced' | 'complained'
export interface VerifiedProviderEvidence {
  tenantId: string; dispatchId: string; route: string; attempt: number
  providerEventId: string; kind: EvidenceKind; sourceAt?: number
}
export interface ProviderEvidence {
  id: string; dispatchId: string; route: string; attempt: number; kind: EvidenceKind
  revision: number; sourceAt?: number; observedAt: number
  verification: 'verified-by-host-port'
}
export interface Event {
  id: string; tenant: string; dispatchId: string; revision: number
  stream: 'dispatch' | 'provider-evidence'
  state: State; at: number; attempt: number; route?: string; policyVersion?: string
  evidence?: ProviderEvidence; schemaVersion: 1
}
export type Result = { kind: 'accepted'; reference: string } | { kind: 'rejected' | 'retryable' | 'unknown' | 'blocked' }
export type ControlKind = 'route' | 'recipient'
export interface ControlState { revision: number; blocked: boolean }
export interface ControlAssertion { tenantId: string; subjectId: string; action: string; resource: string; reason: string; expectedRevision: number; at: number }
export interface Store {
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
export type Risk = 'routine' | 'high' | 'critical'
export interface Limits {
  admissionsPerMinute: number; attemptsPerMinute: number; maxParallel: number
  failureThreshold: number; cooldownMs: number
}
export interface Policy {
  route: string; version: string; maxAttempts: number; backoffMs: number
  risk: Risk; approvedUntil: number; retentionMs: number; limits: Limits; allowDirect?: boolean
}
export interface RetentionDecision { allowed: boolean; hold: boolean; version: string; validUntil: number }
export interface RetentionResult { state: 'erased' | 'held' | 'pending' | 'not-due' | 'blocked'; id: string }
export interface CircuitStatus { failures: number; openUntil: number }
export interface HoldStatus { revision: number; held: boolean }
export interface Ports<E> {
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
export class MailerError extends Error {
  constructor(readonly code: string) { super(code); this.name = 'MailerError' }
}
function reject(code: string): never { throw new MailerError(code) }
function token(v: unknown, max = 256): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/u.test(v)
}
function bounded(v: unknown, low: number, high: number): v is number { return typeof v === 'number' && Number.isSafeInteger(v) && v >= low && v <= high }
function opaque(v: unknown): v is string { return typeof v === 'string' && /^[A-Za-z0-9_.-]{1,128}$/.test(v) }
function address(v: unknown): v is string {
  if (!token(v, 254) || !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+$/u.test(v)) return false
  const [local, domain] = v.split('@') as [string,string]
  return local.length <= 64 && !local.startsWith('.') && !local.endsWith('.') && !local.includes('..') &&
    domain.includes('.') && domain.split('.').every(label => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/u.test(label))
}
function validate(i: Instruction): Instruction {
  if (!i || !address(i.sender) || !address(i.recipient) || !token(i.subject, 256) || /[\u2028\u2029]/u.test(i.subject) ||
      !token(i.payloadRef) || !token(i.purpose) || !token(i.source) || !token(i.idempotencyKey) ||
      !Number.isSafeInteger(i.expiresAt)) reject('MAIL_INVALID')
  return { sender: i.sender, recipient: i.recipient, subject: i.subject, payloadRef: i.payloadRef,
    purpose: i.purpose, source: i.source, idempotencyKey: i.idempotencyKey, expiresAt: i.expiresAt }
}
function summary(d: Dispatch) {
  return { id: d.id, revision: d.revision, state: d.state, attempts: d.attempts, nextAt: d.nextAt, deliveryMode:d.deliveryMode }
}
export function createMailerCore<E>(ports: Ports<E>) {
  async function caller(ctx: E, action: string, resource: string): Promise<Caller> {
    try {
      const c = await ports.resolveCaller(ctx)
      if (!c || !token(c.tenantId) || !token(c.subjectId) || c.assurance == null || !token(resource) ||
          (await ports.decide(c, action, resource))?.allowed !== true) reject('MAIL_DENIED')
      return c
    } catch { reject('MAIL_DENIED') }
  }
  function now() { const t = ports.now(); if (!Number.isSafeInteger(t) || t < 0) reject('MAIL_CLOCK'); return t }
  function event(d: Dispatch): Event { return { id: d.id + ':' + d.revision, tenant: d.tenant, dispatchId: d.id, revision: d.revision, stream: 'dispatch', state: d.state, at: now(), attempt: d.attempts, route: d.route, policyVersion: d.policyVersion, schemaVersion: 1 } }
  async function policy(c: Caller, i: Instruction): Promise<Policy> {
    let p: Policy | undefined
    try { p = await ports.eligibility(c, i) } catch { reject('MAIL_BLOCKED') }
    if (!p || !opaque(p.route) || !opaque(p.version) || !Number.isInteger(p.maxAttempts) || p.maxAttempts < 1 || p.maxAttempts > 20 ||
        !Number.isSafeInteger(p.backoffMs) || p.backoffMs < 1000 || p.backoffMs > 86400000 ||
        !['routine','high','critical'].includes(p.risk) || !Number.isSafeInteger(p.approvedUntil) || p.approvedUntil <= now() ||
        !Number.isSafeInteger(p.retentionMs) || p.retentionMs < 60000 || p.retentionMs > 366*86400000 ||
        !p.limits || !bounded(p.limits.admissionsPerMinute,1,10000) || !bounded(p.limits.attemptsPerMinute,1,10000) ||
        !bounded(p.limits.maxParallel,1,100) || !bounded(p.limits.failureThreshold,1,20) ||
        !bounded(p.limits.cooldownMs,1000,86400000)) reject('MAIL_BLOCKED')
    return p
  }
  async function load(c: Caller, id: string, revision?: number) {
    if (!token(id) || (revision !== undefined && (!Number.isSafeInteger(revision) || revision < 1))) reject('MAIL_INVALID')
    const d = await ports.store.get(c.tenantId, id)
    if (!d || d.tenant !== c.tenantId || d.id !== id) reject('MAIL_NOT_FOUND')
    if (revision !== undefined && d.revision !== revision) reject('MAIL_CONFLICT')
    return d
  }
  async function move(d: Dispatch, patch: Partial<Dispatch>) {
    const n = { ...d, ...patch, revision: d.revision + 1 }
    if (!await ports.store.transition(d, n, event(n))) reject('MAIL_CONFLICT')
    return n
  }
  function validLimit(limit: number) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) reject('MAIL_INVALID')
  }
  async function visible(c: Caller, rows: Dispatch[]) {
    const results = await Promise.all(rows.map(async d => {
      try { return d.tenant === c.tenantId && (await ports.decide(c, 'mailer.read', d.id))?.allowed === true ? summary(d) : undefined }
      catch { return undefined }
    }))
    return results.filter(x => x !== undefined)
  }
  async function capture(c: Caller, action: string, resource: string, revision: number, reason: string) {
    if (!Number.isSafeInteger(revision) || revision < 0 || !/^[A-Z0-9_.-]{1,64}$/.test(reason)) reject('MAIL_INVALID')
    const assertion: ControlAssertion = { tenantId: c.tenantId, subjectId: c.subjectId!, action, resource,
      reason, expectedRevision: revision, at: now() }
    try { if (await ports.captureControl?.(assertion) !== true) reject('MAIL_AUDIT_REQUIRED') }
    catch { reject('MAIL_AUDIT_REQUIRED') }
    return assertion
  }
  async function routeControl(ctx: E, route: string, revision: number, blocked: boolean, reason: string) {
    if (!opaque(route)) reject('MAIL_INVALID')
    const action = blocked ? 'mailer.pause-route' : 'mailer.resume-route'
    const c = await caller(ctx, action, route)
    const a = await capture(c, action, route, revision, reason)
    return ports.store.changeControl(c.tenantId, 'route', route, revision, blocked, a)
  }
  async function dispose(ctx: E, id: string, revision: number, early: boolean, reason: string): Promise<RetentionResult> {
    const c = await caller(ctx, early ? 'mailer.erase' : 'mailer.retention', id)
    const d = await load(c,id,revision)
    const t = now()
    if (!early && d.retentionUntil > t) return { state:'not-due', id }
    let decision: RetentionDecision | undefined
    try { decision = await ports.retentionDecision?.(c,d,early) } catch { return {state:'blocked',id} }
    if (!decision || !opaque(decision.version) || !Number.isSafeInteger(decision.validUntil) ||
        decision.validUntil <= now() || decision.hold !== false || decision.allowed !== true) {
      return { state: decision?.hold === true ? 'held' : 'blocked', id }
    }
    const a = await capture(c,early?'mailer.erase':'mailer.retention',id,revision,reason)
    if (decision.validUntil <= now()) return {state:'blocked',id}
    return ports.store.erase(c.tenantId,id,revision,now(),early,a,decision.validUntil)
  }
  async function admit(ctx: E, input: Instruction, deliveryMode: DeliveryMode) {
      const i = validate(input)
      if (![i.sender,i.recipient].every(a => /@(?:[a-z0-9-]+\.)+test$/i.test(a))) reject('MAIL_SYNTHETIC_ONLY')
      const c = await caller(ctx, deliveryMode==='direct'?'mailer.submit-direct':'mailer.submit', i.source)
      if (i.expiresAt <= now()) reject('MAIL_EXPIRED')
      const p = await policy(c, i)
      if (deliveryMode==='direct' && (p.allowDirect!==true || p.risk!=='routine')) reject('MAIL_BLOCKED')
      if (p.risk !== 'routine') {
        const action='mailer.submit-'+p.risk
        if ((await ports.decide(c,action,i.source))?.allowed !== true) reject('MAIL_DENIED')
        await capture(c,action,i.source,0,'RISK_ADMISSION')
      }
      if (p.approvedUntil <= now() || i.expiresAt <= now()) reject('MAIL_BLOCKED')
      const retentionUntil = i.expiresAt + p.retentionMs
      if (!Number.isSafeInteger(retentionUntil) || i.expiresAt > now()+366*86400000) reject('MAIL_INVALID')
      const d: Dispatch = { deliveryMode, approvedUntil:p.approvedUntil, retentionUntil, risk:p.risk, limits:p.limits, id: ports.id(), tenant: c.tenantId, instruction: i, revision: 1, state: 'queued', attempts: 0, nextAt: now(), route: p.route, policyVersion: p.version }
      if (!token(d.id)) reject('MAIL_INVALID_ID')
      return summary(await ports.store.insert(d, event(d)))
  }
  async function execute(ctx: E, id: string, revision: number, mode: DeliveryMode) {
      const c = await caller(ctx, mode==='direct'?'mailer.execute-direct':'mailer.execute', id)
      const d = await load(c, id, revision)
      if (d.deliveryMode!==mode) reject('MAIL_MODE')
      if (d.state !== 'queued' && d.state !== 'retryable') reject('MAIL_STATE')
      if (d.instruction.expiresAt <= now()) return summary(await move(d, { state: 'expired' }))
      if (d.nextAt > now()) reject('MAIL_NOT_DUE')
      const p = await policy(c, d.instruction)
      if (mode==='direct' && (p.allowDirect!==true || p.risk!=='routine' || d.risk!=='routine')) reject('MAIL_BLOCKED')
      if (p.route !== d.route) reject('MAIL_ROUTE_CHANGED')
      const risk: Risk = d.risk === 'critical' || p.risk === 'critical' ? 'critical' : d.risk === 'high' || p.risk === 'high' ? 'high' : 'routine'
      if (risk !== 'routine') {
        const action='mailer.execute-'+risk
        if ((await ports.decide(c,action,id))?.allowed !== true) reject('MAIL_DENIED')
        await capture(c,action,id,revision,'RISK_EXECUTION')
      }
      if (p.approvedUntil <= now()) reject('MAIL_BLOCKED')
      if (d.instruction.expiresAt <= now()) return summary(await move(d, { state: 'expired' }))
      if (d.attempts >= p.maxAttempts) return summary(await move(d, { state: 'retry-exhausted' }))
      const a = await move(d, { state: 'attempting', route: p.route, risk, approvedUntil:p.approvedUntil, limits:p.limits, policyVersion: p.version, attempts: d.attempts + 1, providerRef: undefined })
      if (a.instruction.expiresAt <= now()) return summary(await move(a, { state: 'expired' }))
      if (p.approvedUntil <= now()) return summary(await move(a, { state: 'policy-blocked' }))
      let result: Result
      try { result = await ports.submit(p.route, a) } catch { result = { kind: 'unknown' } }
      if (result?.kind === 'accepted' && token(result.reference)) return summary(await move(a, { state: 'provider-accepted', providerRef: result.reference }))
      if (result?.kind === 'rejected') return summary(await move(a, { state: 'provider-rejected' }))
      if (result?.kind === 'blocked') return summary(await move(a, { state: 'policy-blocked' }))
      if (result?.kind === 'retryable') {
        const nextAt = now() + Math.min(86400000, p.backoffMs * 2 ** (a.attempts - 1))
        return summary(await move(a, { state: mode==='direct' || a.attempts >= p.maxAttempts ? 'retry-exhausted' : nextAt >= a.instruction.expiresAt ? 'expired' : 'retryable', nextAt }))
      }
      return summary(await move(a, { state: 'outcome-unknown' }))
  }
  return {
    async getErasureStatus(ctx: E,id: string) {
      const c = await caller(ctx,'mailer.read-erasure',id)
      const erased = await ports.store.getErasure(c.tenantId,id)
      if (!erased) reject('MAIL_NOT_FOUND')
      return { id, state:'erased' as const, erasedAt:erased.erasedAt }
    },
    async getRetentionStatus(ctx: E,id: string) {
      const c = await caller(ctx,'mailer.read-retention',id)
      const d = await load(c,id)
      return { id, revision:d.revision, retentionUntil:d.retentionUntil, hold:await ports.store.getHold(c.tenantId,id) }
    },
    async getLegalHold(ctx: E,id: string) {
      const c = await caller(ctx,'mailer.read-hold',id)
      await load(c,id)
      return ports.store.getHold(c.tenantId,id)
    },
    async setLegalHold(ctx: E,id: string,revision: number,held: boolean,reason: string) {
      if (typeof held !== 'boolean') reject('MAIL_INVALID')
      const action = held ? 'mailer.place-hold' : 'mailer.release-hold'
      const c = await caller(ctx,action,id)
      await load(c,id)
      const a = await capture(c,action,id,revision,reason)
      return ports.store.changeHold(c.tenantId,id,revision,held,a)
    },
    async listRetentionDue(ctx: E,limit=50) {
      const c = await caller(ctx,'mailer.list-retention','tenant')
      validLimit(limit)
      return visible(c,await ports.store.retentionDue(c.tenantId,now(),limit))
    },
    async expireRetention(ctx: E,id: string,revision: number,reason: string) {
      return dispose(ctx,id,revision,false,reason)
    },
    async eraseDispatch(ctx: E,id: string,revision: number,reason: string) {
      return dispose(ctx,id,revision,true,reason)
    },
    async rotateEncryptionKeys(ctx: E,limit=50,reason='KEY_ROTATION') {
      const c = await caller(ctx,'mailer.rotate-keys','tenant')
      validLimit(limit)
      await capture(c,'mailer.rotate-keys','tenant',0,reason)
      return ports.store.rotateKeys(c.tenantId,limit)
    },
    async pruneQuota(ctx: E) {
      const c = await caller(ctx,'mailer.prune-quota','tenant')
      return ports.store.pruneQuota(c.tenantId,now())
    },
    async getCircuitStatus(ctx: E,route: string) {
      if (!opaque(route)) reject('MAIL_INVALID')
      const c = await caller(ctx,'mailer.read-route',route)
      return ports.store.circuit(c.tenantId,route)
    },
    async getRouteControl(ctx: E, route: string) {
      if (!opaque(route)) reject('MAIL_INVALID')
      const c = await caller(ctx, 'mailer.read-route', route)
      return ports.store.getControl(c.tenantId, 'route', route)
    },
    async pauseTransportRoute(ctx: E, route: string, revision: number, reason: string) {
      return routeControl(ctx, route, revision, true, reason)
    },
    async resumeTransportRoute(ctx: E, route: string, revision: number, reason: string) {
      return routeControl(ctx, route, revision, false, reason)
    },
    async getSuppressionControl(ctx: E, recipient: string) {
      if (!address(recipient)) reject('MAIL_INVALID')
      const c = await caller(ctx, 'mailer.read-suppression', 'recipient-suppression')
      return ports.store.getControl(c.tenantId, 'recipient', recipient)
    },
    async applySuppression(ctx: E, recipient: string, revision: number, reason: string) {
      if (!address(recipient)) reject('MAIL_INVALID')
      // Access and audit use a tenant-scoped resource, never a recipient address.
      const c = await caller(ctx, 'mailer.suppress', 'recipient-suppression')
      const a = await capture(c, 'mailer.suppress', 'recipient-suppression', revision, reason)
      return ports.store.changeControl(c.tenantId, 'recipient', recipient, revision, true, a)
    },
    async listDue(ctx: E, limit = 50) {
      const c = await caller(ctx, 'mailer.list-due', 'tenant')
      validLimit(limit)
      return visible(c, await ports.store.due(c.tenantId, now(), limit))
    },
    async submitMail(ctx: E,input: Instruction) {
      return admit(ctx,input,'durable')
    },
    async sendDirect(ctx: E,input: Instruction) {
      const d=await admit(ctx,input,'direct')
      if (d.deliveryMode!=='direct') reject('MAIL_MODE')
      if (d.state!=='queued') return d
      return execute(ctx,d.id,d.revision,'direct')
    },
    async getDispatch(ctx: E, id: string) {
      const c = await caller(ctx, 'mailer.read', id)
      return summary(await load(c, id))
    },
    async listDispatches(ctx: E, limit = 50) {
      const c = await caller(ctx, 'mailer.list', 'tenant')
      validLimit(limit)
      return visible(c, await ports.store.list(c.tenantId, limit, false))
    },
    async listFailures(ctx: E, limit = 50) {
      const c = await caller(ctx, 'mailer.list', 'tenant')
      validLimit(limit)
      return visible(c, await ports.store.list(c.tenantId, limit, true))
    },
    async getProviderEvidence(ctx: E, id: string) {
      const c = await caller(ctx, 'mailer.read', id)
      await load(c, id)
      return (await ports.store.getEvidence(c.tenantId, id)).filter(e => e.dispatchId === id)
    },
    async recordProviderEvidence(input: unknown) {
      // Never use raw callback claims as authority or expose a caller-based bypass.
      let e: VerifiedProviderEvidence | undefined
      try { e = await ports.verifyProviderEvidence?.(input) } catch { reject('MAIL_EVIDENCE_DENIED') }
      if (!e || !token(e.tenantId) || !token(e.dispatchId) || !opaque(e.route) ||
          !token(e.providerEventId) || !Number.isInteger(e.attempt) || e.attempt < 1 || e.attempt > 20 ||
          !['provider-accepted','provider-rejected','reported-delivered','bounced','complained'].includes(e.kind) ||
          (e.sourceAt !== undefined && (!Number.isSafeInteger(e.sourceAt) || e.sourceAt < 0))) reject('MAIL_EVIDENCE_DENIED')
      const saved = await ports.store.recordEvidence({
        tenantId: e.tenantId, dispatchId: e.dispatchId, route: e.route, attempt: e.attempt,
        providerEventId: e.providerEventId, kind: e.kind, sourceAt: e.sourceAt
      },now())
      return { id: saved.id, revision: saved.revision }
    },
    async getAttemptHistory(ctx: E, id: string) {
      const c = await caller(ctx, 'mailer.read', id)
      await load(c, id)
      return (await ports.store.history(c.tenantId, id)).filter(e => e.tenant === c.tenantId && e.dispatchId === id && e.stream === 'dispatch')
    },
    async recoverInterruptedAttempt(ctx: E, id: string, revision: number, reason: string) {
      const c = await caller(ctx, 'mailer.reconcile', id)
      const d = await load(c, id, revision)
      if (d.state !== 'attempting' || await ports.confirmQuiescent?.(d) !== true) reject('MAIL_STATE')
      await capture(c, 'mailer.recover-interrupted', id, revision, reason)
      return summary(await move(d, { state: 'outcome-unknown' }))
    },
    async relay(ctx: E, limit = 50) {
      const c = await caller(ctx, 'mailer.relay', 'tenant')
      validLimit(limit)
      if (!ports.publish) reject('MAIL_RELAY_UNAVAILABLE')
      let acknowledged = 0
      for (const e of await ports.store.pendingEvents(c.tenantId, limit)) {
        if (e.tenant !== c.tenantId || (await ports.decide(c, 'mailer.publish', e.dispatchId))?.allowed !== true) continue
        if (await ports.publish(e) === true) {
          await ports.store.acknowledgeEvent(c.tenantId, e.id)
          acknowledged++
        }
      }
      return acknowledged
    },
    async cancelPendingDispatch(ctx: E, id: string, revision: number) {
      const c = await caller(ctx, 'mailer.cancel', id)
      const d = await load(c, id, revision)
      if (d.state !== 'queued' && d.state !== 'retryable') reject('MAIL_STATE')
      return summary(await move(d, { state: 'cancelled' }))
    },
    async dispatchPending(ctx: E,id: string,revision: number) {
      return execute(ctx,id,revision,'durable')
    },
    async reconcileAttempt(ctx: E, id: string, revision: number, reason: string) {
      const c = await caller(ctx, 'mailer.reconcile', id)
      const d = await load(c, id, revision)
      if (d.state !== 'outcome-unknown') reject('MAIL_STATE')
      await capture(c, 'mailer.reconcile', id, revision, reason)
      let result: Result
      try {
        result = await ports.store.evidenceOutcome(c.tenantId,id,d.attempts)
        if (result.kind !== 'accepted') result = await ports.reconcile(d)
      } catch { return summary(d) }
      if (result?.kind === 'accepted' && token(result.reference)) return summary(await move(d, { state: 'provider-accepted', providerRef: result.reference }))
      if (result?.kind === 'rejected') return summary(await move(d, { state: 'provider-rejected' }))
      // Definitive non-submission is required for retry; current eligibility is checked again at execution.
      if (result?.kind === 'retryable') return summary(await move(d, { state: d.deliveryMode==='direct'?'retry-exhausted':'retryable', nextAt: now() }))
      return summary(d)
    }
  }
}
