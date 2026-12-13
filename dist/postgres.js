import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { MailerError } from './core.js';
function identifier(value) {
    if (!/^[a-z][a-z0-9_]{0,62}$/.test(value))
        throw new MailerError('MAIL_DATABASE_CONFIG');
    return '"' + value + '"';
}
async function transaction(pool, work) {
    let client;
    try {
        client = await pool.connect();
    }
    catch {
        throw new MailerError('MAIL_STORE_UNAVAILABLE');
    }
    let discard = false;
    try {
        await client.query('BEGIN');
        const result = await work(client);
        await client.query('COMMIT');
        return result;
    }
    catch (error) {
        try {
            await client.query('ROLLBACK');
        }
        catch {
            discard = true;
        }
        if (error instanceof MailerError)
            throw error;
        throw new MailerError('MAIL_STORE_UNAVAILABLE');
    }
    finally {
        client.release(discard);
    }
}
function validKeyId(id) {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(id))
        throw new MailerError('MAIL_DATABASE_CONFIG');
}
export async function runMailerMigrations(pool, schema, runtimeRole, initialKeyId) {
    validKeyId(initialKeyId);
    const s = identifier(schema), role = identifier(runtimeRole);
    await transaction(pool, async (c) => {
        await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['mailer-migrations:' + schema]);
        // Infrastructure allocates schema and scoped roles; this migration does not provision them.
        await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', ['mailer-key:' + schema]);
        await c.query(`CREATE TABLE IF NOT EXISTS ${s}.key_policy (singleton boolean PRIMARY KEY CHECK(singleton), active_id text NOT NULL, schema_version integer NOT NULL)`);
        await c.query(`INSERT INTO ${s}.key_policy(singleton,active_id,schema_version) VALUES(true,$1,2) ON CONFLICT(singleton) DO NOTHING`, [initialKeyId]);
        const installed = (await c.query(`SELECT schema_version FROM ${s}.key_policy WHERE singleton`)).rows[0];
        if (installed?.schema_version !== 2)
            throw new MailerError('MAIL_DATABASE_CONFIG');
        await c.query(`REVOKE ALL ON ${s}.key_policy FROM PUBLIC`);
        await c.query(`REVOKE ALL ON ${s}.key_policy FROM ${role}`);
        await c.query(`GRANT SELECT ON ${s}.key_policy TO ${role}`);
        await c.query(`CREATE TABLE IF NOT EXISTS ${s}.dispatch (
      tenant text NOT NULL, id text NOT NULL, identity text NOT NULL,
      revision integer NOT NULL CHECK(revision > 0), state text NOT NULL, next_at bigint NOT NULL, retention_until bigint NOT NULL, route text NOT NULL, delivery_mode text NOT NULL CHECK(delivery_mode IN ('direct','durable')),
      key_id text NOT NULL, sealed text NOT NULL, PRIMARY KEY(tenant,id), UNIQUE(tenant,identity)
    )`);
        await c.query(`CREATE TABLE IF NOT EXISTS ${s}.event (
      tenant text NOT NULL, id text NOT NULL, dispatch_id text NOT NULL,
      revision integer NOT NULL, stream text NOT NULL CHECK(stream IN ('dispatch','provider-evidence')),
      body jsonb NOT NULL, relayed boolean NOT NULL DEFAULT false,
      PRIMARY KEY(tenant,id), UNIQUE(tenant,dispatch_id,stream,revision),
      FOREIGN KEY(tenant,dispatch_id) REFERENCES ${s}.dispatch(tenant,id)
    )`);
        await c.query(`CREATE TABLE IF NOT EXISTS ${s}.evidence (
      tenant text NOT NULL, id text NOT NULL, dispatch_id text NOT NULL,
      revision integer NOT NULL, attempt integer NOT NULL, kind text NOT NULL,
      fingerprint text NOT NULL, body jsonb NOT NULL,
      PRIMARY KEY(tenant,id), UNIQUE(tenant,dispatch_id,revision),
      FOREIGN KEY(tenant,dispatch_id) REFERENCES ${s}.dispatch(tenant,id)
    )`);
        await c.query(`CREATE TABLE IF NOT EXISTS ${s}.tombstone (
      tenant text NOT NULL, identity text NOT NULL, id text NOT NULL, erased_at bigint NOT NULL,
      PRIMARY KEY(tenant,identity), UNIQUE(tenant,id)
    )`);
        await c.query(`CREATE TABLE IF NOT EXISTS ${s}.hold (
      tenant text NOT NULL, dispatch_id text NOT NULL, revision integer NOT NULL, held boolean NOT NULL,
      PRIMARY KEY(tenant,dispatch_id), FOREIGN KEY(tenant,dispatch_id) REFERENCES ${s}.dispatch(tenant,id)
    )`);
        await c.query(`CREATE TABLE IF NOT EXISTS ${s}.hold_history (
      tenant text NOT NULL, dispatch_id text NOT NULL, revision integer NOT NULL, held boolean NOT NULL, assertion jsonb NOT NULL,
      PRIMARY KEY(tenant,dispatch_id,revision), FOREIGN KEY(tenant,dispatch_id) REFERENCES ${s}.dispatch(tenant,id)
    )`);
        await c.query(`CREATE TABLE IF NOT EXISTS ${s}.quota (
      tenant text NOT NULL, kind text NOT NULL, bucket bigint NOT NULL, route text NOT NULL, count integer NOT NULL,
      PRIMARY KEY(tenant,kind,bucket,route)
    )`);
        await c.query(`CREATE TABLE IF NOT EXISTS ${s}.circuit (
      tenant text NOT NULL, route text NOT NULL, failures integer NOT NULL, open_until bigint NOT NULL,
      PRIMARY KEY(tenant,route)
    )`);
        await c.query(`CREATE TABLE IF NOT EXISTS ${s}.control (
      tenant text NOT NULL, kind text NOT NULL CHECK(kind IN ('route','recipient')),
      target text NOT NULL, revision integer NOT NULL CHECK(revision > 0), blocked boolean NOT NULL,
      PRIMARY KEY(tenant,kind,target)
    )`);
        await c.query(`CREATE TABLE IF NOT EXISTS ${s}.control_history (
      tenant text NOT NULL, kind text NOT NULL, target text NOT NULL, revision integer NOT NULL,
      blocked boolean NOT NULL, assertion jsonb NOT NULL,
      PRIMARY KEY(tenant,kind,target,revision),
      FOREIGN KEY(tenant,kind,target) REFERENCES ${s}.control(tenant,kind,target)
    )`);
        await c.query(`CREATE INDEX IF NOT EXISTS mailer_due ON ${s}.dispatch(tenant,state,next_at)`);
        await c.query(`CREATE INDEX IF NOT EXISTS mailer_event_pending ON ${s}.event(tenant,relayed,dispatch_id,revision)`);
        for (const table of ['dispatch', 'event', 'evidence', 'control', 'control_history', 'tombstone', 'hold', 'hold_history', 'quota', 'circuit']) {
            await c.query(`ALTER TABLE ${s}.${table} ENABLE ROW LEVEL SECURITY`);
            await c.query(`ALTER TABLE ${s}.${table} FORCE ROW LEVEL SECURITY`);
            await c.query(`DROP POLICY IF EXISTS mailer_tenant ON ${s}.${table}`);
            await c.query(`CREATE POLICY mailer_tenant ON ${s}.${table} TO ${role}
        USING (tenant = nullif(current_setting('mailer.tenant',true),''))
        WITH CHECK (tenant = nullif(current_setting('mailer.tenant',true),''))`);
            await c.query(`REVOKE ALL ON ${s}.${table} FROM PUBLIC`);
        }
        await c.query(`GRANT USAGE ON SCHEMA ${s} TO ${role}`);
        await c.query(`GRANT SELECT, INSERT, UPDATE(revision,state,next_at,key_id,sealed) ON ${s}.dispatch TO ${role}`);
        await c.query(`GRANT SELECT, INSERT, UPDATE(relayed) ON ${s}.event TO ${role}`);
        await c.query(`GRANT SELECT, INSERT ON ${s}.evidence TO ${role}`);
        await c.query(`GRANT SELECT, INSERT, UPDATE(revision,blocked) ON ${s}.control TO ${role}`);
        await c.query(`GRANT SELECT, INSERT ON ${s}.control_history TO ${role}`);
        for (const t of ['dispatch', 'event', 'evidence', 'hold', 'hold_history'])
            await c.query(`GRANT DELETE ON ${s}.${t} TO ${role}`);
        await c.query(`GRANT SELECT, INSERT ON ${s}.tombstone TO ${role}`);
        await c.query(`GRANT SELECT, INSERT, UPDATE(revision,held) ON ${s}.hold TO ${role}`);
        await c.query(`GRANT SELECT, INSERT ON ${s}.hold_history TO ${role}`);
        await c.query(`GRANT SELECT, INSERT, UPDATE(count), DELETE ON ${s}.quota TO ${role}`);
        await c.query(`GRANT SELECT, INSERT, UPDATE(failures,open_until) ON ${s}.circuit TO ${role}`);
    });
}
/** Operator-only activation using the separate migration credential; never expose via application HTTP. */
export async function activateMailerEncryptionKey(pool, schema, expectedId, nextId) {
    validKeyId(expectedId);
    validKeyId(nextId);
    if (expectedId === nextId)
        throw new MailerError('MAIL_DATABASE_CONFIG');
    const s = identifier(schema);
    await transaction(pool, async (c) => {
        await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', ['mailer-key:' + schema]);
        const r = await c.query(`UPDATE ${s}.key_policy SET active_id=$2 WHERE singleton AND active_id=$1 AND schema_version=2`, [expectedId, nextId]);
        if (r.rowCount !== 1)
            throw new MailerError('MAIL_CONFLICT');
    });
}
export async function createPostgresStore(o, now) {
    const s = identifier(o.schema);
    identifier(o.runtimeRole);
    if (o.encryptionKey.byteLength !== 32 || o.identityKey.byteLength !== 32 ||
        Buffer.from(o.encryptionKey).equals(Buffer.from(o.identityKey)))
        throw new MailerError('MAIL_DATABASE_CONFIG');
    const encryptionKey = Buffer.from(o.encryptionKey), identityKey = Buffer.from(o.identityKey);
    const activeKeyId = o.encryptionKeyId;
    validKeyId(activeKeyId);
    const keys = new Map([[activeKeyId, encryptionKey]]);
    for (const [id, key] of Object.entries(o.previousEncryptionKeys ?? {})) {
        if (!/^[A-Za-z0-9_.-]{1,64}$/.test(id) || keys.has(id) || key.byteLength !== 32 ||
            Buffer.from(key).equals(identityKey))
            throw new MailerError('MAIL_DATABASE_CONFIG');
        keys.set(id, Buffer.from(key));
    }
    const aad = (tenant, id, keyId) => Buffer.from(JSON.stringify([tenant, id, keyId]));
    function seal(d) {
        const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', encryptionKey, nonce);
        cipher.setAAD(aad(d.tenant, d.id, activeKeyId));
        const ciphertext = Buffer.concat([cipher.update(JSON.stringify(d), 'utf8'), cipher.final()]);
        return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64');
    }
    function open(row) {
        try {
            const data = Buffer.from(String(row.sealed), 'base64');
            const keyId = String(row.key_id), key = keys.get(keyId);
            if (!key)
                throw new Error();
            const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
            cipher.setAAD(aad(String(row.tenant), String(row.id), keyId));
            cipher.setAuthTag(data.subarray(12, 28));
            const d = JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8'));
            if (d.tenant !== row.tenant || d.id !== row.id || d.revision !== row.revision || d.state !== row.state || d.nextAt !== Number(row.next_at) || d.retentionUntil !== Number(row.retention_until) || d.route !== row.route || d.deliveryMode !== row.delivery_mode)
                throw new Error();
            return d;
        }
        catch {
            throw new MailerError('MAIL_STORE_INTEGRITY');
        }
    }
    const identity = (d) => createHmac('sha256', identityKey)
        .update(JSON.stringify([d.tenant, d.instruction.idempotencyKey])).digest('hex');
    const controlKey = (tenant, kind, target) => createHmac('sha256', identityKey)
        .update(JSON.stringify(['control', tenant, kind, kind === 'recipient' ? target.toLowerCase() : target])).digest('hex');
    async function keyPolicy(c) {
        await c.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))', ['mailer-key:' + o.schema]);
        const row = (await c.query(`SELECT active_id,schema_version FROM ${s}.key_policy WHERE singleton`)).rows[0];
        if (row?.active_id !== activeKeyId || row.schema_version !== 2)
            throw new MailerError('MAIL_KEY_POLICY');
    }
    async function scoped(tenant, work) {
        return transaction(o.pool, async (c) => {
            await keyPolicy(c);
            await c.query("SELECT set_config('mailer.tenant',$1,true)", [tenant]);
            return work(c);
        });
    }
    await transaction(o.pool, async (c) => {
        const r = await c.query("SELECT current_user AS role, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname=current_user");
        const role = r.rows[0];
        if (!role || role.role !== o.runtimeRole || role.rolsuper !== false || role.rolbypassrls !== false ||
            role.rolcreaterole !== false || role.rolcreatedb !== false)
            throw new MailerError('MAIL_DATABASE_ROLE');
        await keyPolicy(c);
        const keyRole = (await c.query(`SELECT pg_has_role(current_user,relowner,'MEMBER') AS owns,
      has_table_privilege(current_user,oid,'UPDATE') AS writable FROM pg_class WHERE oid=to_regclass($1)`, [o.schema + '.key_policy'])).rows[0];
        if (!keyRole || keyRole.owns !== false || keyRole.writable !== false)
            throw new MailerError('MAIL_DATABASE_ROLE');
        await c.query(`SELECT delivery_mode,retention_until,key_id,route,sealed FROM ${s}.dispatch LIMIT 0`);
        for (const t of ['dispatch', 'event', 'evidence', 'control', 'control_history', 'tombstone', 'hold', 'hold_history', 'quota', 'circuit']) {
            const check = await c.query(`SELECT relrowsecurity, relforcerowsecurity,
        pg_has_role(current_user,relowner,'MEMBER') AS owns FROM pg_class
        WHERE oid=to_regclass($1)`, [o.schema + '.' + t]);
            const row = check.rows[0];
            if (!row || row.relrowsecurity !== true || row.relforcerowsecurity !== true || row.owns !== false)
                throw new MailerError('MAIL_DATABASE_ROLE');
            await c.query(`SELECT 1 FROM ${s}.${t} LIMIT 0`);
        }
    });
    async function lockControls(c, tenant) {
        await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', ['mailer-control:' + o.schema + ':' + tenant]);
    }
    async function consumeQuota(c, tenant, kind, route, at, max) {
        const bucket = Math.floor(at / 60000);
        const r = await c.query(`INSERT INTO ${s}.quota AS q(tenant,kind,bucket,route,count) VALUES($1,$2,$3,$4,1)
      ON CONFLICT(tenant,kind,bucket,route) DO UPDATE SET count=q.count+1 WHERE q.count < $5 RETURNING count`, [tenant, kind, bucket, route, max]);
        if (r.rowCount !== 1)
            throw new MailerError('MAIL_QUOTA');
    }
    async function circuitStatus(c, tenant, route) {
        const r = await c.query(`SELECT failures,open_until FROM ${s}.circuit WHERE tenant=$1 AND route=$2`, [tenant, route]);
        return r.rows[0] ? { failures: Number(r.rows[0].failures), openUntil: Number(r.rows[0].open_until) } : { failures: 0, openUntil: 0 };
    }
    async function checkAttempt(c, d, at) {
        const route = d.route;
        const status = await circuitStatus(c, d.tenant, route);
        if (status.openUntil > at)
            throw new MailerError('MAIL_CIRCUIT_OPEN');
        const active = await c.query(`SELECT count(*) AS n FROM ${s}.dispatch WHERE tenant=$1 AND route=$2 AND state='attempting'`, [d.tenant, route]);
        const cap = status.openUntil > 0 ? 1 : d.limits.maxParallel;
        if (Number(active.rows[0]?.n) >= cap)
            throw new MailerError('MAIL_CAPACITY');
        await consumeQuota(c, d.tenant, 'attempt', 'tenant', at, d.limits.attemptsPerMinute);
    }
    async function finishAttempt(c, previous, next, at) {
        if (previous.state !== 'attempting' || next.state === 'attempting' || next.state === 'expired' || next.state === 'policy-blocked')
            return;
        const route = previous.route;
        const status = await circuitStatus(c, previous.tenant, route);
        // Permanent recipient rejection is not evidence of a provider outage.
        if (next.state === 'provider-rejected')
            return;
        const failures = next.state === 'provider-accepted' ? 0 : Math.min(1000000, status.failures + 1);
        const openUntil = failures === 0 ? 0 : failures >= previous.limits.failureThreshold || status.openUntil > 0 ?
            Math.max(status.openUntil, at + previous.limits.cooldownMs) : 0;
        await c.query(`INSERT INTO ${s}.circuit(tenant,route,failures,open_until) VALUES($1,$2,$3,$4)
      ON CONFLICT(tenant,route) DO UPDATE SET failures=excluded.failures,open_until=excluded.open_until`, [previous.tenant, route, failures, openUntil]);
    }
    async function holdState(c, tenant, id) {
        const r = await c.query(`SELECT revision,held FROM ${s}.hold WHERE tenant=$1 AND dispatch_id=$2`, [tenant, id]);
        return r.rows[0] ? { revision: Number(r.rows[0].revision), held: r.rows[0].held === true } : { revision: 0, held: false };
    }
    async function controlState(c, tenant, kind, target) {
        const r = await c.query(`SELECT revision,blocked FROM ${s}.control WHERE tenant=$1 AND kind=$2 AND target=$3`, [tenant, kind, controlKey(tenant, kind, target)]);
        return r.rows[0] ? { revision: Number(r.rows[0].revision), blocked: r.rows[0].blocked === true } : { revision: 0, blocked: false };
    }
    async function checkControls(c, d) {
        if (!d.route || (await controlState(c, d.tenant, 'route', d.route)).blocked ||
            (await controlState(c, d.tenant, 'recipient', d.instruction.recipient)).blocked)
            throw new MailerError('MAIL_BLOCKED');
    }
    async function rejectConflictingEvidence(c, d) {
        if (d.attempts === 0)
            return;
        const r = await c.query(`SELECT 1 FROM ${s}.evidence WHERE tenant=$1 AND dispatch_id=$2
      AND attempt <= $3 AND kind IN ('provider-accepted','reported-delivered','bounced','complained') LIMIT 1`, [d.tenant, d.id, d.attempts]);
        if (r.rows.length)
            throw new MailerError('MAIL_EVIDENCE_CONFLICT');
    }
    async function append(c, e) {
        await c.query(`INSERT INTO ${s}.event(tenant,id,dispatch_id,revision,stream,body)
      VALUES($1,$2,$3,$4,$5,$6::jsonb)`, [e.tenant, e.id, e.dispatchId, e.revision, e.stream, JSON.stringify(e)]);
    }
    return {
        async insert(d, e) {
            return scoped(d.tenant, async (c) => {
                await lockControls(c, d.tenant);
                const erased = await c.query(`SELECT 1 FROM ${s}.tombstone WHERE tenant=$1 AND identity=$2`, [d.tenant, identity(d)]);
                if (erased.rows.length)
                    throw new MailerError('MAIL_ERASED');
                const result = await c.query(`INSERT INTO ${s}.dispatch(tenant,id,identity,revision,state,next_at,retention_until,route,delivery_mode,key_id,sealed)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(tenant,identity) DO NOTHING RETURNING id`, [d.tenant, d.id, identity(d), d.revision, d.state, d.nextAt, d.retentionUntil, d.route, d.deliveryMode, activeKeyId, seal(d)]);
                if (result.rowCount === 1) {
                    await checkControls(c, d);
                    await consumeQuota(c, d.tenant, 'admission', 'tenant', e.at, d.limits.admissionsPerMinute);
                    await append(c, e);
                    return d;
                }
                const existing = await c.query(`SELECT * FROM ${s}.dispatch WHERE tenant=$1 AND identity=$2`, [d.tenant, identity(d)]);
                if (!existing.rows[0])
                    throw new MailerError('MAIL_CONFLICT');
                const saved = open(existing.rows[0]);
                if (saved.deliveryMode !== d.deliveryMode || JSON.stringify(saved.instruction) !== JSON.stringify(d.instruction))
                    throw new MailerError('MAIL_IDEMPOTENCY_CONFLICT');
                return saved;
            });
        },
        async get(tenant, id) {
            return scoped(tenant, async (c) => {
                const result = await c.query(`SELECT * FROM ${s}.dispatch WHERE tenant=$1 AND id=$2`, [tenant, id]);
                return result.rows[0] ? open(result.rows[0]) : undefined;
            });
        },
        async transition(previous, next, e) {
            if (previous.tenant !== next.tenant || previous.id !== next.id || next.revision !== previous.revision + 1 ||
                previous.retentionUntil !== next.retentionUntil || previous.route !== next.route ||
                previous.deliveryMode !== next.deliveryMode || JSON.stringify(previous.instruction) !== JSON.stringify(next.instruction))
                throw new MailerError('MAIL_CONFLICT');
            return scoped(previous.tenant, async (c) => {
                await lockControls(c, next.tenant);
                if (next.state === 'attempting' || (previous.state === 'outcome-unknown' && next.state === 'retryable')) {
                    await rejectConflictingEvidence(c, previous);
                    if (next.state === 'attempting') {
                        await checkControls(c, next);
                        await checkAttempt(c, next, e.at);
                    }
                }
                const r = await c.query(`UPDATE ${s}.dispatch SET revision=$3,state=$4,next_at=$5,key_id=$6,sealed=$7
          WHERE tenant=$1 AND id=$2 AND revision=$8`, [next.tenant, next.id, next.revision, next.state, next.nextAt, activeKeyId, seal(next), previous.revision]);
                if (r.rowCount !== 1)
                    throw new MailerError('MAIL_CONFLICT');
                await finishAttempt(c, previous, next, e.at);
                await append(c, e);
                return true;
            });
        },
        async list(tenant, limit, failures) {
            return scoped(tenant, async (c) => (await c.query(`SELECT * FROM ${s}.dispatch WHERE tenant=$1
        AND (NOT $3::boolean OR state IN ('retryable','outcome-unknown','provider-rejected','retry-exhausted','expired','policy-blocked','attempting'))
        ORDER BY id LIMIT $2`, [tenant, limit, failures])).rows.map(open));
        },
        async due(tenant, now, limit) {
            return scoped(tenant, async (c) => (await c.query(`SELECT * FROM ${s}.dispatch WHERE tenant=$1
        AND delivery_mode='durable' AND state IN ('queued','retryable') AND next_at <= $2 ORDER BY next_at,id LIMIT $3`, [tenant, now, limit])).rows.map(open));
        },
        async getErasure(tenant, id) {
            return scoped(tenant, async (c) => {
                const row = (await c.query(`SELECT erased_at FROM ${s}.tombstone WHERE tenant=$1 AND id=$2`, [tenant, id])).rows[0];
                return row ? { erasedAt: Number(row.erased_at) } : undefined;
            });
        },
        async getHold(tenant, id) { return scoped(tenant, c => holdState(c, tenant, id)); },
        async changeHold(tenant, id, expected, held, assertion) {
            return scoped(tenant, async (c) => {
                await lockControls(c, tenant);
                const row = await c.query(`SELECT 1 FROM ${s}.dispatch WHERE tenant=$1 AND id=$2`, [tenant, id]);
                if (!row.rows.length)
                    throw new MailerError('MAIL_NOT_FOUND');
                const current = await holdState(c, tenant, id);
                if (current.revision !== expected)
                    throw new MailerError('MAIL_CONFLICT');
                const revision = expected + 1;
                await c.query(`INSERT INTO ${s}.hold(tenant,dispatch_id,revision,held) VALUES($1,$2,$3,$4)
          ON CONFLICT(tenant,dispatch_id) DO UPDATE SET revision=excluded.revision,held=excluded.held`, [tenant, id, revision, held]);
                await c.query(`INSERT INTO ${s}.hold_history(tenant,dispatch_id,revision,held,assertion)
          VALUES($1,$2,$3,$4,$5::jsonb)`, [tenant, id, revision, held, JSON.stringify(assertion)]);
                return { revision, held };
            });
        },
        async retentionDue(tenant, now, limit) {
            return scoped(tenant, async (c) => (await c.query(`SELECT * FROM ${s}.dispatch WHERE tenant=$1 AND retention_until <= $2
        ORDER BY retention_until,id LIMIT $3`, [tenant, now, limit])).rows.map(open));
        },
        async erase(tenant, id, expected, requestedAt, early, assertion, validUntil) {
            return scoped(tenant, async (c) => {
                await lockControls(c, tenant);
                const row = (await c.query(`SELECT * FROM ${s}.dispatch WHERE tenant=$1 AND id=$2`, [tenant, id])).rows[0];
                if (!row)
                    throw new MailerError('MAIL_NOT_FOUND');
                const d = open(row);
                if (d.revision !== expected || assertion.tenantId !== tenant || assertion.resource !== id ||
                    assertion.expectedRevision !== expected)
                    throw new MailerError('MAIL_CONFLICT');
                if ((await holdState(c, tenant, id)).held)
                    return { state: 'held', id };
                const at = now();
                if (!Number.isSafeInteger(at) || at < requestedAt || at >= validUntil)
                    return { state: 'blocked', id };
                if (!early && d.retentionUntil > at)
                    return { state: 'not-due', id };
                if (['queued', 'retryable', 'attempting', 'outcome-unknown'].includes(d.state))
                    return { state: 'pending', id };
                const pending = await c.query(`SELECT 1 FROM ${s}.event WHERE tenant=$1 AND dispatch_id=$2 AND NOT relayed LIMIT 1`, [tenant, id]);
                if (pending.rows.length)
                    return { state: 'pending', id };
                await c.query(`INSERT INTO ${s}.tombstone(tenant,identity,id,erased_at) VALUES($1,$2,$3,$4)`, [tenant, row.identity, id, at]);
                for (const t of ['hold_history', 'hold', 'evidence', 'event'])
                    await c.query(`DELETE FROM ${s}.${t} WHERE tenant=$1 AND dispatch_id=$2`, [tenant, id]);
                await c.query(`DELETE FROM ${s}.dispatch WHERE tenant=$1 AND id=$2`, [tenant, id]);
                return { state: 'erased', id };
            });
        },
        async rotateKeys(tenant, limit) {
            return scoped(tenant, async (c) => {
                await lockControls(c, tenant);
                const rows = (await c.query(`SELECT * FROM ${s}.dispatch WHERE tenant=$1 AND key_id<>$2 ORDER BY id LIMIT $3 FOR UPDATE`, [tenant, activeKeyId, limit + 1])).rows;
                for (const row of rows.slice(0, limit)) {
                    const d = open(row);
                    await c.query(`UPDATE ${s}.dispatch SET key_id=$3,sealed=$4 WHERE tenant=$1 AND id=$2`, [tenant, d.id, activeKeyId, seal(d)]);
                }
                return { rotated: Math.min(rows.length, limit), remaining: rows.length > limit };
            });
        },
        async circuit(tenant, route) { return scoped(tenant, c => circuitStatus(c, tenant, route)); },
        async pruneQuota(tenant, now) {
            return scoped(tenant, async (c) => {
                await lockControls(c, tenant);
                const r = await c.query(`DELETE FROM ${s}.quota WHERE tenant=$1 AND bucket < $2`, [tenant, Math.floor(now / 60000) - 1440]);
                return r.rowCount ?? 0;
            });
        },
        async getControl(tenant, kind, target) {
            return scoped(tenant, c => controlState(c, tenant, kind, target));
        },
        async changeControl(tenant, kind, target, expectedRevision, blocked, assertion) {
            return scoped(tenant, async (c) => {
                await lockControls(c, tenant);
                const current = await controlState(c, tenant, kind, target);
                if (current.revision !== expectedRevision || assertion.tenantId !== tenant ||
                    assertion.expectedRevision !== expectedRevision)
                    throw new MailerError('MAIL_CONFLICT');
                const key = controlKey(tenant, kind, target), revision = current.revision + 1;
                await c.query(`INSERT INTO ${s}.control(tenant,kind,target,revision,blocked) VALUES($1,$2,$3,$4,$5)
          ON CONFLICT(tenant,kind,target) DO UPDATE SET revision=excluded.revision,blocked=excluded.blocked`, [tenant, kind, key, revision, blocked]);
                await c.query(`INSERT INTO ${s}.control_history(tenant,kind,target,revision,blocked,assertion)
          VALUES($1,$2,$3,$4,$5,$6::jsonb)`, [tenant, kind, key, revision, blocked, JSON.stringify(assertion)]);
                return { revision, blocked };
            });
        },
        async history(tenant, id) {
            return scoped(tenant, async (c) => (await c.query(`SELECT body FROM ${s}.event WHERE tenant=$1 AND dispatch_id=$2 AND stream='dispatch'
        ORDER BY revision LIMIT 256`, [tenant, id])).rows.map(r => r.body));
        },
        async recordEvidence(e, observedAt) {
            return scoped(e.tenantId, async (c) => {
                await lockControls(c, e.tenantId);
                const id = createHmac('sha256', identityKey).update(JSON.stringify(['provider-evidence', e.tenantId, e.route, e.providerEventId])).digest('hex');
                const fingerprint = createHmac('sha256', identityKey).update(JSON.stringify([e.dispatchId, e.route, e.attempt, e.kind, e.sourceAt ?? null])).digest('hex');
                const existing = await c.query(`SELECT fingerprint,body FROM ${s}.evidence WHERE tenant=$1 AND id=$2`, [e.tenantId, id]);
                if (existing.rows[0]) {
                    if (existing.rows[0].fingerprint !== fingerprint)
                        throw new MailerError('MAIL_EVIDENCE_CONFLICT');
                    return existing.rows[0].body;
                }
                const attempt = await c.query(`SELECT 1 FROM ${s}.event WHERE tenant=$1 AND dispatch_id=$2 AND stream='dispatch'
          AND body->>'state'='attempting' AND body->>'attempt'=$3 AND body->>'route'=$4 LIMIT 1`, [e.tenantId, e.dispatchId, String(e.attempt), e.route]);
                if (!attempt.rows.length)
                    throw new MailerError('MAIL_EVIDENCE_DENIED');
                const row = await c.query(`SELECT * FROM ${s}.dispatch WHERE tenant=$1 AND id=$2`, [e.tenantId, e.dispatchId]);
                if (!row.rows[0])
                    throw new MailerError('MAIL_EVIDENCE_DENIED');
                const d = open(row.rows[0]);
                const seq = await c.query(`SELECT COALESCE(max(revision),0)+1 AS next FROM ${s}.evidence WHERE tenant=$1 AND dispatch_id=$2`, [e.tenantId, e.dispatchId]);
                const revision = Number(seq.rows[0]?.next);
                if (!Number.isSafeInteger(revision) || revision < 1 || revision > 256)
                    throw new MailerError('MAIL_EVIDENCE_CONFLICT');
                const evidence = { id, dispatchId: e.dispatchId, route: e.route, attempt: e.attempt, kind: e.kind,
                    revision, sourceAt: e.sourceAt, observedAt, verification: 'verified-by-host-port' };
                await c.query(`INSERT INTO ${s}.evidence(tenant,id,dispatch_id,revision,attempt,kind,fingerprint,body)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`, [e.tenantId, id, e.dispatchId, revision, e.attempt, e.kind, fingerprint, JSON.stringify(evidence)]);
                await append(c, { id: 'evidence:' + id, tenant: e.tenantId, dispatchId: e.dispatchId, revision,
                    stream: 'provider-evidence', state: d.state, at: observedAt, attempt: e.attempt, route: e.route, evidence, schemaVersion: 1 });
                return evidence;
            });
        },
        async getEvidence(tenant, dispatchId) {
            return scoped(tenant, async (c) => (await c.query(`SELECT body FROM ${s}.evidence WHERE tenant=$1 AND dispatch_id=$2
        ORDER BY revision LIMIT 256`, [tenant, dispatchId])).rows.map(r => r.body));
        },
        async evidenceOutcome(tenant, id, attempt) {
            return scoped(tenant, async (c) => {
                const r = await c.query(`SELECT kind,id FROM ${s}.evidence WHERE tenant=$1 AND dispatch_id=$2 AND attempt=$3
          AND kind IN ('provider-rejected','provider-accepted','reported-delivered','bounced','complained')
          ORDER BY revision LIMIT 256`, [tenant, id, attempt]);
                if (r.rows.some(x => x.kind === 'provider-rejected'))
                    return { kind: 'unknown' };
                const positive = r.rows.find(x => ['provider-accepted', 'reported-delivered', 'bounced', 'complained'].includes(String(x.kind)));
                return positive ? { kind: 'accepted', reference: 'evidence:' + String(positive.id) } : { kind: 'unknown' };
            });
        },
        async pendingEvents(tenant, limit) {
            return scoped(tenant, async (c) => (await c.query(`SELECT body FROM ${s}.event WHERE tenant=$1 AND NOT relayed
        ORDER BY dispatch_id,stream,revision LIMIT $2`, [tenant, limit])).rows.map(r => r.body));
        },
        async acknowledgeEvent(tenant, id) {
            await scoped(tenant, async (c) => { await c.query(`UPDATE ${s}.event SET relayed=true WHERE tenant=$1 AND id=$2`, [tenant, id]); });
        }
    };
}
