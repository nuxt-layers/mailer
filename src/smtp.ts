import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { MailerError, type Dispatch, type Result } from './core.js'
const require = createRequire(import.meta.url)
interface SmtpClient {
  sendMail(message: Record<string, unknown>): Promise<{ accepted?: unknown[]; rejected?: unknown[] }>
  verify(): Promise<unknown>
}
interface SmtpLibrary { createTransport(options: Record<string, unknown>): SmtpClient }
export interface SmtpOptions {
  route: string
  host: string
  port: number
  mode: 'synthetic-desktop' | 'authenticated-tls'
  implicitTls?: boolean
  auth?: { user: string; pass: string }
  /** Resolve immutable, approved text only. Never dereference arbitrary URLs or paths. */
  resolveText(dispatch: Readonly<Dispatch>): Promise<string>
}
export function createSmtpTransport(o: SmtpOptions) {
  const synthetic = o.mode === 'synthetic-desktop'
  if (!o.route || !/^[a-zA-Z0-9.-]+$/.test(o.host) || !Number.isInteger(o.port) || o.port < 1 || o.port > 65535 ||
      (synthetic ? o.port !== 1025 || !['127.0.0.1','mailpit'].includes(o.host) || !!o.auth || process.env.NODE_ENV === 'production'
        : o.mode !== 'authenticated-tls' || !o.auth?.user || !o.auth?.pass)) throw new MailerError('MAIL_TRANSPORT_CONFIG')
  const route = o.route
  const library = require('nodemailer') as SmtpLibrary
  const transport = library.createTransport({
    host: o.host, port: o.port, secure: !synthetic && o.implicitTls === true,
    requireTLS: !synthetic && o.implicitTls !== true,
    ignoreTLS: synthetic, auth: synthetic ? undefined : { ...o.auth },
    tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 30000,
    disableFileAccess: true, disableUrlAccess: true, logger: false, debug: false, pool: false
  })
  return {
    async readiness() {
      try { await transport.verify(); return { state: 'transport-reachable' as const } }
      catch { return { state: 'unavailable' as const } }
    },
    async submit(selected: string, d: Readonly<Dispatch>): Promise<Result> {
      if (selected !== route || (synthetic && ![d.instruction.sender,d.instruction.recipient].every(a=>/^[^@]+@(?:[a-z0-9-]+\.)+test$/i.test(a)))) return { kind: 'rejected' }
      let text: string
      try { text = await o.resolveText(d) } catch { return { kind: 'retryable' } }
      if (typeof text !== 'string' || !text.trim() || Buffer.byteLength(text,'utf8') > 256*1024 || text.includes('\u0000')) return { kind: 'rejected' }
      // Correlation identifier is locally generated, not a remote delivery receipt.
      const id = '<' + createHash('sha256').update(JSON.stringify([d.tenant,d.id,d.attempts])).digest('hex') + '@mailer.invalid>'
      if (id.length > 900) return { kind: 'rejected' }
      try {
        const result = await transport.sendMail({
          from: d.instruction.sender, to: d.instruction.recipient,
          envelope: { from: d.instruction.sender, to: [d.instruction.recipient] },
          subject: d.instruction.subject, text, messageId: id,
          disableFileAccess: true, disableUrlAccess: true
        })
        if (result.accepted?.length === 1 && result.rejected?.length === 0) return { kind: 'accepted', reference: id }
        return { kind: 'unknown' }
      } catch (error) {
        const e = error as { command?: unknown; responseCode?: unknown } | null
        // Only a definitive negative SMTP response at a known submission phase permits retry.
        if (e && ['MAIL FROM','RCPT TO','DATA'].includes(String(e.command)) &&
            typeof e.responseCode === 'number' && Number.isInteger(e.responseCode)) {
          if (e.responseCode >= 400 && e.responseCode < 500) return { kind: 'retryable' }
          if (e.responseCode >= 500 && e.responseCode < 600) return { kind: 'rejected' }
        }
        return { kind: 'unknown' }
      }
    },
    // SMTP alone has no authoritative status query. Never infer non-submission.
    async reconcile(): Promise<Result> { return { kind: 'unknown' } }
  }
}
