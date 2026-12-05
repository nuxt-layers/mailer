export type State = 'queued' | 'attempting' | 'provider-accepted' | 'provider-rejected' | 'retryable' | 'outcome-unknown' | 'expired' | 'cancelled'
export interface Caller { tenantId: string; subjectId: string | null; assurance: unknown }
export interface Instruction { sender: string; recipient: string; subject: string; payloadRef: string; purpose: string; source: string; idempotencyKey: string; expiresAt: number }
export interface Dispatch { id: string; tenant: string; instruction: Instruction; revision: number; state: State; attempts: number; nextAt: number; route?: string; providerRef?: string; policyVersion?: string }
export interface Event { id: string; tenant: string; dispatchId: string; revision: number; state: State; at: number; schemaVersion: 1 }
export type Result = { kind: 'accepted'; reference: string } | { kind: 'rejected' | 'retryable' | 'unknown' }
export interface Store {
  // Atomic unique tenant/idempotency insert with event; mismatched instruction must reject.
  insert(record: Dispatch, event: Event): Promise<Dispatch>
  get(tenant: string, id: string): Promise<Dispatch | undefined>
  // Compare-and-swap record and append event atomically; false on conflict.
  transition(previous: Dispatch, next: Dispatch, event: Event): Promise<boolean>
  list(tenant: string, limit: number, failures: boolean): Promise<Dispatch[]>
  history(tenant: string, id: string): Promise<Event[]>
  pendingEvents(tenant: string, limit: number): Promise<Event[]>
  acknowledgeEvent(tenant: string, id: string): Promise<void>
}
export interface Policy { route: string; version: string; maxAttempts: number; backoffMs: number }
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
}
export class MailerError extends Error {
  constructor(readonly code: string) { super(code); this.name = 'MailerError' }
}
function reject(code: string): never { throw new MailerError(code) }
function token(v: unknown, max = 256): v is string {
  return typeof v === 'string' && v.length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/u.test(v)
}
function address(v: unknown): boolean {
  return token(v, 254) && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/u.test(v)
}
function validate(i: Instruction): Instruction {
  if (!i || !address(i.sender) || !address(i.recipient) || !token(i.subject, 998) ||
      !token(i.payloadRef) || !token(i.purpose) || !token(i.source) || !token(i.idempotencyKey) ||
      !Number.isSafeInteger(i.expiresAt)) reject('MAIL_INVALID')
  return { sender: i.sender, recipient: i.recipient, subject: i.subject, payloadRef: i.payloadRef,
    purpose: i.purpose, source: i.source, idempotencyKey: i.idempotencyKey, expiresAt: i.expiresAt }
}
function summary(d: Dispatch) {
  return { id: d.id, revision: d.revision, state: d.state, attempts: d.attempts, nextAt: d.nextAt }
}
export function createMailer<E>(ports: Ports<E>) {
  async function caller(ctx: E, action: string, resource: string): Promise<Caller> {
    const c = await ports.resolveCaller(ctx)
    if (!c || !token(c.tenantId) || !token(c.subjectId) || c.assurance == null || (await ports.decide(c, action, resource))?.allowed !== true) reject('MAIL_DENIED')
    return c
  }
  function now() { const t = ports.now(); if (!Number.isSafeInteger(t) || t < 0) reject('MAIL_CLOCK'); return t }
  function event(d: Dispatch): Event { return { id: d.id + ':' + d.revision, tenant: d.tenant, dispatchId: d.id, revision: d.revision, state: d.state, at: now(), schemaVersion: 1 } }
  async function policy(c: Caller, i: Instruction): Promise<Policy> {
    const p = await ports.eligibility(c, i)
    if (!p || !token(p.route) || !token(p.version) || !Number.isInteger(p.maxAttempts) || p.maxAttempts < 1 || p.maxAttempts > 20 ||
        !Number.isSafeInteger(p.backoffMs) || p.backoffMs < 1000 || p.backoffMs > 86400000) reject('MAIL_BLOCKED')
    return p
  }
  async function load(c: Caller, id: string, revision?: number) {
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
  return {
    async submitMail(ctx: E, input: Instruction) {
      const i = validate(input)
      const c = await caller(ctx, 'mailer.submit', i.source)
      if (i.expiresAt <= now()) reject('MAIL_EXPIRED')
      const p = await policy(c, i)
      const d: Dispatch = { id: ports.id(), tenant: c.tenantId, instruction: i, revision: 1, state: 'queued', attempts: 0, nextAt: now(), policyVersion: p.version }
      if (!token(d.id)) reject('MAIL_INVALID_ID')
      return summary(await ports.store.insert(d, event(d)))
    },
    async getDispatch(ctx: E, id: string) {
      const c = await caller(ctx, 'mailer.read', id)
      return summary(await load(c, id))
    },
    async listDispatches(ctx: E, limit = 50) {
      const c = await caller(ctx, 'mailer.list', 'tenant')
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) reject('MAIL_INVALID')
      const rows = await ports.store.list(c.tenantId, limit, false)
      const visible = await Promise.all(rows.map(async d => d.tenant === c.tenantId && (await ports.decide(c, 'mailer.read', d.id))?.allowed === true ? summary(d) : undefined))
      return visible.filter(x => x !== undefined)
    },
    async listFailures(ctx: E, limit = 50) {
      const c = await caller(ctx, 'mailer.list', 'tenant')
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) reject('MAIL_INVALID')
      const rows = await ports.store.list(c.tenantId, limit, true)
      const visible = await Promise.all(rows.map(async d => d.tenant === c.tenantId && (await ports.decide(c, 'mailer.read', d.id))?.allowed === true ? summary(d) : undefined))
      return visible.filter(x => x !== undefined)
    },
    async getAttemptHistory(ctx: E, id: string) {
      const c = await caller(ctx, 'mailer.read', id)
      await load(c, id)
      return ports.store.history(c.tenantId, id)
    },
    async recoverInterruptedAttempt(ctx: E, id: string, revision: number) {
      const c = await caller(ctx, 'mailer.reconcile', id)
      const d = await load(c, id, revision)
      if (d.state !== 'attempting' || await ports.confirmQuiescent?.(d) !== true) reject('MAIL_STATE')
      return summary(await move(d, { state: 'outcome-unknown' }))
    },
    async relay(ctx: E, limit = 50) {
      const c = await caller(ctx, 'mailer.relay', 'tenant')
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) reject('MAIL_INVALID')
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
    async dispatchPending(ctx: E, id: string, revision: number) {
      const c = await caller(ctx, 'mailer.execute', id)
      const d = await load(c, id, revision)
      if (d.state !== 'queued' && d.state !== 'retryable') reject('MAIL_STATE')
      if (d.instruction.expiresAt <= now()) return summary(await move(d, { state: 'expired' }))
      if (d.nextAt > now()) reject('MAIL_NOT_DUE')
      const p = await policy(c, d.instruction)
      if (d.attempts >= p.maxAttempts) return summary(await move(d, { state: 'provider-rejected' }))
      const a = await move(d, { state: 'attempting', route: p.route, policyVersion: p.version, attempts: d.attempts + 1, providerRef: undefined })
      let result: Result
      try { result = await ports.submit(p.route, a) } catch { result = { kind: 'unknown' } }
      if (result?.kind === 'accepted' && token(result.reference)) return summary(await move(a, { state: 'provider-accepted', providerRef: result.reference }))
      if (result?.kind === 'rejected') return summary(await move(a, { state: 'provider-rejected' }))
      if (result?.kind === 'retryable') {
        const nextAt = now() + Math.min(86400000, p.backoffMs * 2 ** (a.attempts - 1))
        return summary(await move(a, { state: a.attempts >= p.maxAttempts ? 'provider-rejected' : nextAt >= a.instruction.expiresAt ? 'expired' : 'retryable', nextAt }))
      }
      return summary(await move(a, { state: 'outcome-unknown' }))
    },
    async reconcileAttempt(ctx: E, id: string, revision: number) {
      const c = await caller(ctx, 'mailer.reconcile', id)
      const d = await load(c, id, revision)
      if (d.state !== 'outcome-unknown') reject('MAIL_STATE')
      let result: Result
      try { result = await ports.reconcile(d) } catch { return summary(d) }
      if (result?.kind === 'accepted' && token(result.reference)) return summary(await move(d, { state: 'provider-accepted', providerRef: result.reference }))
      if (result?.kind === 'rejected') return summary(await move(d, { state: 'provider-rejected' }))
      // Definitive non-submission is required for retry; current eligibility is checked again at execution.
      if (result?.kind === 'retryable') return summary(await move(d, { state: 'retryable', nextAt: now() }))
      return summary(d)
    }
  }
}

export { composeMailer, type Composition } from './compose.js'
export { runMailerMigrations, type SqlPool, type DatabaseOptions } from './postgres.js'
export { createSmtpTransport, type SmtpOptions } from './smtp.js'
