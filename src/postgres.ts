import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { MailerError, type Dispatch, type Event, type Store, type ControlKind, type ControlAssertion, type VerifiedProviderEvidence, type ProviderEvidence } from './core.js'

export interface SqlClient {
  query(sql: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>
  release(error?: Error | boolean): void
}
export interface SqlPool { connect(): Promise<SqlClient> }
export interface DatabaseOptions {
  pool: SqlPool
  schema: string
  runtimeRole: string
  /** Separate 32-byte server-side keys, never source-controlled. */
  encryptionKey: Uint8Array
  identityKey: Uint8Array
}
function identifier(value: string) {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(value)) throw new MailerError('MAIL_DATABASE_CONFIG')
  return '"' + value + '"'
}
async function transaction<T>(pool: SqlPool, work: (client: SqlClient) => Promise<T>): Promise<T> {
  let client: SqlClient
  try { client = await pool.connect() } catch { throw new MailerError('MAIL_STORE_UNAVAILABLE') }
  let discard = false
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { discard = true }
    if (error instanceof MailerError) throw error
    throw new MailerError('MAIL_STORE_UNAVAILABLE')
  } finally { client.release(discard) }
}
export async function runMailerMigrations(pool: SqlPool, schema: string, runtimeRole: string) {
  const s = identifier(schema), role = identifier(runtimeRole)
  await transaction(pool, async c => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['mailer-migrations:' + schema])
    // Infrastructure allocates schema and scoped roles; this migration does not provision them.
    await c.query(`CREATE TABLE IF NOT EXISTS ${s}.dispatch (
      tenant text NOT NULL, id text NOT NULL, identity text NOT NULL,
      revision integer NOT NULL CHECK(revision > 0), state text NOT NULL, next_at bigint NOT NULL,
      sealed text NOT NULL, PRIMARY KEY(tenant,id), UNIQUE(tenant,identity)
    )`)
    await c.query(`CREATE TABLE IF NOT EXISTS ${s}.event (
      tenant text NOT NULL, id text NOT NULL, dispatch_id text NOT NULL,
      revision integer NOT NULL, stream text NOT NULL CHECK(stream IN ('dispatch','provider-evidence')),
      body jsonb NOT NULL, relayed boolean NOT NULL DEFAULT false,
      PRIMARY KEY(tenant,id), UNIQUE(tenant,dispatch_id,stream,revision),
      FOREIGN KEY(tenant,dispatch_id) REFERENCES ${s}.dispatch(tenant,id)
    )`)
    await c.query(`CREATE TABLE IF NOT EXISTS ${s}.evidence (
      tenant text NOT NULL, id text NOT NULL, dispatch_id text NOT NULL,
      revision integer NOT NULL, attempt integer NOT NULL, kind text NOT NULL,
      fingerprint text NOT NULL, body jsonb NOT NULL,
      PRIMARY KEY(tenant,id), UNIQUE(tenant,dispatch_id,revision),
      FOREIGN KEY(tenant,dispatch_id) REFERENCES ${s}.dispatch(tenant,id)
    )`)
    await c.query(`CREATE TABLE IF NOT EXISTS ${s}.control (
      tenant text NOT NULL, kind text NOT NULL CHECK(kind IN ('route','recipient')),
      target text NOT NULL, revision integer NOT NULL CHECK(revision > 0), blocked boolean NOT NULL,
      PRIMARY KEY(tenant,kind,target)
    )`)
    await c.query(`CREATE TABLE IF NOT EXISTS ${s}.control_history (
      tenant text NOT NULL, kind text NOT NULL, target text NOT NULL, revision integer NOT NULL,
      blocked boolean NOT NULL, assertion jsonb NOT NULL,
      PRIMARY KEY(tenant,kind,target,revision),
      FOREIGN KEY(tenant,kind,target) REFERENCES ${s}.control(tenant,kind,target)
    )`)
    await c.query(`CREATE INDEX IF NOT EXISTS mailer_due ON ${s}.dispatch(tenant,state,next_at)`)
    await c.query(`CREATE INDEX IF NOT EXISTS mailer_event_pending ON ${s}.event(tenant,relayed,dispatch_id,revision)`)
    for (const table of ['dispatch','event','evidence','control','control_history']) {
      await c.query(`ALTER TABLE ${s}.${table} ENABLE ROW LEVEL SECURITY`)
      await c.query(`ALTER TABLE ${s}.${table} FORCE ROW LEVEL SECURITY`)
      await c.query(`DROP POLICY IF EXISTS mailer_tenant ON ${s}.${table}`)
      await c.query(`CREATE POLICY mailer_tenant ON ${s}.${table} TO ${role}
        USING (tenant = nullif(current_setting('mailer.tenant',true),''))
        WITH CHECK (tenant = nullif(current_setting('mailer.tenant',true),''))`)
      await c.query(`REVOKE ALL ON ${s}.${table} FROM PUBLIC`)
    }
    await c.query(`GRANT USAGE ON SCHEMA ${s} TO ${role}`)
    await c.query(`GRANT SELECT, INSERT, UPDATE(revision,state,next_at,sealed) ON ${s}.dispatch TO ${role}`)
    await c.query(`GRANT SELECT, INSERT, UPDATE(relayed) ON ${s}.event TO ${role}`)
    await c.query(`GRANT SELECT, INSERT ON ${s}.evidence TO ${role}`)
    await c.query(`GRANT SELECT, INSERT, UPDATE(revision,blocked) ON ${s}.control TO ${role}`)
    await c.query(`GRANT SELECT, INSERT ON ${s}.control_history TO ${role}`)
  })
}
export async function createPostgresStore(o: DatabaseOptions): Promise<Store> {
  const s = identifier(o.schema)
  identifier(o.runtimeRole)
  if (o.encryptionKey.byteLength !== 32 || o.identityKey.byteLength !== 32 ||
      Buffer.from(o.encryptionKey).equals(Buffer.from(o.identityKey))) throw new MailerError('MAIL_DATABASE_CONFIG')
  const encryptionKey = Buffer.from(o.encryptionKey), identityKey = Buffer.from(o.identityKey)
  const aad = (tenant: string, id: string) => Buffer.from(JSON.stringify([tenant,id]))
  function seal(d: Dispatch) {
    const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', encryptionKey, nonce)
    cipher.setAAD(aad(d.tenant,d.id))
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(d),'utf8'),cipher.final()])
    return Buffer.concat([nonce,cipher.getAuthTag(),ciphertext]).toString('base64')
  }
  function open(row: Record<string, unknown>): Dispatch {
    try {
      const data = Buffer.from(String(row.sealed),'base64')
      const cipher = createDecipheriv('aes-256-gcm', encryptionKey, data.subarray(0,12))
      cipher.setAAD(aad(String(row.tenant),String(row.id)))
      cipher.setAuthTag(data.subarray(12,28))
      const d = JSON.parse(Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString('utf8')) as Dispatch
      if (d.tenant !== row.tenant || d.id !== row.id || d.revision !== row.revision || d.state !== row.state || d.nextAt !== Number(row.next_at)) throw new Error()
      return d
    } catch { throw new MailerError('MAIL_STORE_INTEGRITY') }
  }
  const identity = (d: Dispatch) => createHmac('sha256',identityKey)
    .update(JSON.stringify([d.tenant,d.instruction.idempotencyKey])).digest('hex')
  const controlKey = (tenant: string, kind: ControlKind, target: string) => createHmac('sha256',identityKey)
    .update(JSON.stringify(['control',tenant,kind,kind === 'recipient' ? target.toLowerCase() : target])).digest('hex')
  async function scoped<T>(tenant: string, work: (c: SqlClient) => Promise<T>) {
    return transaction(o.pool, async c => {
      await c.query("SELECT set_config('mailer.tenant',$1,true)",[tenant])
      return work(c)
    })
  }
  await transaction(o.pool, async c => {
    const r = await c.query("SELECT current_user AS role, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname=current_user")
    const role = r.rows[0]
    if (!role || role.role !== o.runtimeRole || role.rolsuper !== false || role.rolbypassrls !== false ||
        role.rolcreaterole !== false || role.rolcreatedb !== false) throw new MailerError('MAIL_DATABASE_ROLE')
    for (const t of ['dispatch','event','evidence','control','control_history']) {
      const check = await c.query(`SELECT relrowsecurity, relforcerowsecurity,
        pg_has_role(current_user,relowner,'MEMBER') AS owns FROM pg_class
        WHERE oid=to_regclass($1)`, [o.schema+'.'+t])
      const row = check.rows[0]
      if (!row || row.relrowsecurity !== true || row.relforcerowsecurity !== true || row.owns !== false) throw new MailerError('MAIL_DATABASE_ROLE')
      await c.query(`SELECT 1 FROM ${s}.${t} LIMIT 0`)
    }
  })
  async function lockControls(c: SqlClient, tenant: string) {
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['mailer-control:'+o.schema+':'+tenant])
  }
  async function controlState(c: SqlClient, tenant: string, kind: ControlKind, target: string) {
    const r = await c.query(`SELECT revision,blocked FROM ${s}.control WHERE tenant=$1 AND kind=$2 AND target=$3`,
      [tenant,kind,controlKey(tenant,kind,target)])
    return r.rows[0] ? { revision: Number(r.rows[0].revision), blocked: r.rows[0].blocked === true } : { revision: 0, blocked: false }
  }
  async function checkControls(c: SqlClient, d: Dispatch) {
    if (!d.route || (await controlState(c,d.tenant,'route',d.route)).blocked ||
        (await controlState(c,d.tenant,'recipient',d.instruction.recipient)).blocked) throw new MailerError('MAIL_BLOCKED')
  }
  async function rejectConflictingEvidence(c: SqlClient, d: Dispatch) {
    if (d.attempts === 0) return
    const r = await c.query(`SELECT 1 FROM ${s}.evidence WHERE tenant=$1 AND dispatch_id=$2
      AND attempt <= $3 AND kind IN ('provider-accepted','reported-delivered','bounced','complained') LIMIT 1`,
      [d.tenant,d.id,d.attempts])
    if (r.rows.length) throw new MailerError('MAIL_EVIDENCE_CONFLICT')
  }
  async function append(c: SqlClient,e: Event) {
    await c.query(`INSERT INTO ${s}.event(tenant,id,dispatch_id,revision,stream,body)
      VALUES($1,$2,$3,$4,$5,$6::jsonb)`,[e.tenant,e.id,e.dispatchId,e.revision,e.stream,JSON.stringify(e)])
  }
  return {
    async insert(d,e) {
      return scoped(d.tenant,async c => {
        await lockControls(c,d.tenant)
        const result = await c.query(`INSERT INTO ${s}.dispatch(tenant,id,identity,revision,state,next_at,sealed)
          VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(tenant,identity) DO NOTHING RETURNING id`,
          [d.tenant,d.id,identity(d),d.revision,d.state,d.nextAt,seal(d)])
        if (result.rowCount === 1) { await checkControls(c,d); await append(c,e); return d }
        const existing = await c.query(`SELECT * FROM ${s}.dispatch WHERE tenant=$1 AND identity=$2`,[d.tenant,identity(d)])
        if (!existing.rows[0]) throw new MailerError('MAIL_CONFLICT')
        const saved = open(existing.rows[0])
        if (JSON.stringify(saved.instruction) !== JSON.stringify(d.instruction)) throw new MailerError('MAIL_IDEMPOTENCY_CONFLICT')
        return saved
      })
    },
    async get(tenant,id) {
      return scoped(tenant,async c => {
        const result = await c.query(`SELECT * FROM ${s}.dispatch WHERE tenant=$1 AND id=$2`,[tenant,id])
        return result.rows[0] ? open(result.rows[0]) : undefined
      })
    },
    async transition(previous,next,e) {
      if (previous.tenant !== next.tenant || previous.id !== next.id || next.revision !== previous.revision+1 ||
          JSON.stringify(previous.instruction) !== JSON.stringify(next.instruction)) throw new MailerError('MAIL_CONFLICT')
      return scoped(previous.tenant,async c => {
        if (next.state === 'attempting' || (previous.state === 'outcome-unknown' && next.state === 'retryable')) {
          await lockControls(c,next.tenant)
          await rejectConflictingEvidence(c,previous)
          if (next.state === 'attempting') await checkControls(c,next)
        }
        const r = await c.query(`UPDATE ${s}.dispatch SET revision=$3,state=$4,next_at=$5,sealed=$6
          WHERE tenant=$1 AND id=$2 AND revision=$7`,
          [next.tenant,next.id,next.revision,next.state,next.nextAt,seal(next),previous.revision])
        if (r.rowCount !== 1) return false
        await append(c,e)
        return true
      })
    },
    async list(tenant,limit,failures) {
      return scoped(tenant,async c => (await c.query(`SELECT * FROM ${s}.dispatch WHERE tenant=$1
        AND (NOT $3::boolean OR state IN ('retryable','outcome-unknown','provider-rejected','retry-exhausted','expired','attempting'))
        ORDER BY id LIMIT $2`,[tenant,limit,failures])).rows.map(open))
    },
    async due(tenant,now,limit) {
      return scoped(tenant,async c => (await c.query(`SELECT * FROM ${s}.dispatch WHERE tenant=$1
        AND state IN ('queued','retryable') AND next_at <= $2 ORDER BY next_at,id LIMIT $3`,[tenant,now,limit])).rows.map(open))
    },
    async getControl(tenant,kind,target) {
      return scoped(tenant,c => controlState(c,tenant,kind,target))
    },
    async changeControl(tenant,kind,target,expectedRevision,blocked,assertion: ControlAssertion) {
      return scoped(tenant,async c => {
        await lockControls(c,tenant)
        const current = await controlState(c,tenant,kind,target)
        if (current.revision !== expectedRevision || assertion.tenantId !== tenant ||
            assertion.expectedRevision !== expectedRevision) throw new MailerError('MAIL_CONFLICT')
        const key = controlKey(tenant,kind,target), revision = current.revision+1
        await c.query(`INSERT INTO ${s}.control(tenant,kind,target,revision,blocked) VALUES($1,$2,$3,$4,$5)
          ON CONFLICT(tenant,kind,target) DO UPDATE SET revision=excluded.revision,blocked=excluded.blocked`,
          [tenant,kind,key,revision,blocked])
        await c.query(`INSERT INTO ${s}.control_history(tenant,kind,target,revision,blocked,assertion)
          VALUES($1,$2,$3,$4,$5,$6::jsonb)`,[tenant,kind,key,revision,blocked,JSON.stringify(assertion)])
        return { revision,blocked }
      })
    },
    async history(tenant,id) {
      return scoped(tenant,async c => (await c.query(`SELECT body FROM ${s}.event WHERE tenant=$1 AND dispatch_id=$2 AND stream='dispatch'
        ORDER BY revision LIMIT 256`,[tenant,id])).rows.map(r=>r.body as Event))
    },
    async recordEvidence(e: VerifiedProviderEvidence, observedAt) {
      return scoped(e.tenantId,async c => {
        await lockControls(c,e.tenantId)
        const id = createHmac('sha256',identityKey).update(JSON.stringify(['provider-evidence',e.tenantId,e.route,e.providerEventId])).digest('hex')
        const fingerprint = createHmac('sha256',identityKey).update(JSON.stringify([e.dispatchId,e.route,e.attempt,e.kind,e.sourceAt??null])).digest('hex')
        const existing = await c.query(`SELECT fingerprint,body FROM ${s}.evidence WHERE tenant=$1 AND id=$2`,[e.tenantId,id])
        if (existing.rows[0]) {
          if (existing.rows[0].fingerprint !== fingerprint) throw new MailerError('MAIL_EVIDENCE_CONFLICT')
          return existing.rows[0].body as ProviderEvidence
        }
        const attempt = await c.query(`SELECT 1 FROM ${s}.event WHERE tenant=$1 AND dispatch_id=$2 AND stream='dispatch'
          AND body->>'state'='attempting' AND body->>'attempt'=$3 AND body->>'route'=$4 LIMIT 1`,
          [e.tenantId,e.dispatchId,String(e.attempt),e.route])
        if (!attempt.rows.length) throw new MailerError('MAIL_EVIDENCE_DENIED')
        const row = await c.query(`SELECT * FROM ${s}.dispatch WHERE tenant=$1 AND id=$2`,[e.tenantId,e.dispatchId])
        if (!row.rows[0]) throw new MailerError('MAIL_EVIDENCE_DENIED')
        const d = open(row.rows[0])
        const seq = await c.query(`SELECT COALESCE(max(revision),0)+1 AS next FROM ${s}.evidence WHERE tenant=$1 AND dispatch_id=$2`,[e.tenantId,e.dispatchId])
        const revision = Number(seq.rows[0]?.next)
        if (!Number.isSafeInteger(revision) || revision < 1 || revision > 2147483647) throw new MailerError('MAIL_EVIDENCE_CONFLICT')
        const evidence: ProviderEvidence = { id, dispatchId:e.dispatchId, route:e.route, attempt:e.attempt, kind:e.kind,
          revision, sourceAt:e.sourceAt, observedAt, verification:'verified-by-host-port' }
        await c.query(`INSERT INTO ${s}.evidence(tenant,id,dispatch_id,revision,attempt,kind,fingerprint,body)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,[e.tenantId,id,e.dispatchId,revision,e.attempt,e.kind,fingerprint,JSON.stringify(evidence)])
        await append(c,{ id:'evidence:'+id, tenant:e.tenantId, dispatchId:e.dispatchId, revision,
          stream:'provider-evidence', state:d.state, at:observedAt, attempt:e.attempt, route:e.route, evidence, schemaVersion:1 })
        return evidence
      })
    },
    async getEvidence(tenant,dispatchId) {
      return scoped(tenant,async c => (await c.query(`SELECT body FROM ${s}.evidence WHERE tenant=$1 AND dispatch_id=$2
        ORDER BY revision LIMIT 256`,[tenant,dispatchId])).rows.map(r=>r.body as ProviderEvidence))
    },
    async pendingEvents(tenant,limit) {
      return scoped(tenant,async c => (await c.query(`SELECT body FROM ${s}.event WHERE tenant=$1 AND NOT relayed
        ORDER BY dispatch_id,stream,revision LIMIT $2`,[tenant,limit])).rows.map(r=>r.body as Event))
    },
    async acknowledgeEvent(tenant,id) {
      await scoped(tenant,async c => { await c.query(`UPDATE ${s}.event SET relayed=true WHERE tenant=$1 AND id=$2`,[tenant,id]) })
    }
  }
}
