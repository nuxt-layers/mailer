import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { MailerError, type Dispatch, type Event, type Store } from './index.js'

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
      revision integer NOT NULL CHECK(revision > 0), state text NOT NULL,
      sealed text NOT NULL, PRIMARY KEY(tenant,id), UNIQUE(tenant,identity)
    )`)
    await c.query(`CREATE TABLE IF NOT EXISTS ${s}.event (
      tenant text NOT NULL, id text NOT NULL, dispatch_id text NOT NULL,
      revision integer NOT NULL, body jsonb NOT NULL, relayed boolean NOT NULL DEFAULT false,
      PRIMARY KEY(tenant,id), UNIQUE(tenant,dispatch_id,revision),
      FOREIGN KEY(tenant,dispatch_id) REFERENCES ${s}.dispatch(tenant,id)
    )`)
    await c.query(`CREATE INDEX IF NOT EXISTS mailer_event_pending ON ${s}.event(tenant,relayed,dispatch_id,revision)`)
    for (const table of ['dispatch','event']) {
      await c.query(`ALTER TABLE ${s}.${table} ENABLE ROW LEVEL SECURITY`)
      await c.query(`ALTER TABLE ${s}.${table} FORCE ROW LEVEL SECURITY`)
      await c.query(`DROP POLICY IF EXISTS mailer_tenant ON ${s}.${table}`)
      await c.query(`CREATE POLICY mailer_tenant ON ${s}.${table} TO ${role}
        USING (tenant = nullif(current_setting('mailer.tenant',true),''))
        WITH CHECK (tenant = nullif(current_setting('mailer.tenant',true),''))`)
      await c.query(`REVOKE ALL ON ${s}.${table} FROM PUBLIC`)
    }
    await c.query(`GRANT USAGE ON SCHEMA ${s} TO ${role}`)
    await c.query(`GRANT SELECT, INSERT, UPDATE(revision,state,sealed) ON ${s}.dispatch TO ${role}`)
    await c.query(`GRANT SELECT, INSERT, UPDATE(relayed) ON ${s}.event TO ${role}`)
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
      if (d.tenant !== row.tenant || d.id !== row.id || d.revision !== row.revision || d.state !== row.state) throw new Error()
      return d
    } catch { throw new MailerError('MAIL_STORE_INTEGRITY') }
  }
  const identity = (d: Dispatch) => createHmac('sha256',identityKey)
    .update(JSON.stringify([d.tenant,d.instruction.idempotencyKey])).digest('hex')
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
    for (const t of ['dispatch','event']) {
      const check = await c.query(`SELECT relrowsecurity, relforcerowsecurity,
        pg_has_role(current_user,relowner,'MEMBER') AS owns FROM pg_class
        WHERE oid=to_regclass($1)`, [o.schema+'.'+t])
      const row = check.rows[0]
      if (!row || row.relrowsecurity !== true || row.relforcerowsecurity !== true || row.owns !== false) throw new MailerError('MAIL_DATABASE_ROLE')
      await c.query(`SELECT 1 FROM ${s}.${t} LIMIT 0`)
    }
  })
  async function append(c: SqlClient,e: Event) {
    await c.query(`INSERT INTO ${s}.event(tenant,id,dispatch_id,revision,body)
      VALUES($1,$2,$3,$4,$5::jsonb)`,[e.tenant,e.id,e.dispatchId,e.revision,JSON.stringify(e)])
  }
  return {
    async insert(d,e) {
      return scoped(d.tenant,async c => {
        const result = await c.query(`INSERT INTO ${s}.dispatch(tenant,id,identity,revision,state,sealed)
          VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(tenant,identity) DO NOTHING RETURNING id`,
          [d.tenant,d.id,identity(d),d.revision,d.state,seal(d)])
        if (result.rowCount === 1) { await append(c,e); return d }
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
        const r = await c.query(`UPDATE ${s}.dispatch SET revision=$3,state=$4,sealed=$5
          WHERE tenant=$1 AND id=$2 AND revision=$6`,
          [next.tenant,next.id,next.revision,next.state,seal(next),previous.revision])
        if (r.rowCount !== 1) return false
        await append(c,e)
        return true
      })
    },
    async list(tenant,limit,failures) {
      return scoped(tenant,async c => (await c.query(`SELECT * FROM ${s}.dispatch WHERE tenant=$1
        AND (NOT $3::boolean OR state IN ('retryable','outcome-unknown','provider-rejected','expired','attempting'))
        ORDER BY id LIMIT $2`,[tenant,limit,failures])).rows.map(open))
    },
    async history(tenant,id) {
      return scoped(tenant,async c => (await c.query(`SELECT body FROM ${s}.event WHERE tenant=$1 AND dispatch_id=$2
        ORDER BY revision LIMIT 256`,[tenant,id])).rows.map(r=>r.body as Event))
    },
    async pendingEvents(tenant,limit) {
      return scoped(tenant,async c => (await c.query(`SELECT body FROM ${s}.event WHERE tenant=$1 AND NOT relayed
        ORDER BY dispatch_id,revision LIMIT $2`,[tenant,limit])).rows.map(r=>r.body as Event))
    },
    async acknowledgeEvent(tenant,id) {
      await scoped(tenant,async c => { await c.query(`UPDATE ${s}.event SET relayed=true WHERE tenant=$1 AND id=$2`,[tenant,id]) })
    }
  }
}
