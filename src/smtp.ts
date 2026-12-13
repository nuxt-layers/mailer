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
  /** Explicit opt-in to inspect the local synthetic mailbox (never production). */
  inspectMailpit?: boolean
}
export function messageIdentity(tenant: string,id: string,attempt: number) {
  return createHash('sha256').update(JSON.stringify([tenant,id,attempt])).digest('hex')+'@mailer.invalid'
}
async function boundedJson(response: Response): Promise<unknown> {
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('application/json')) throw new Error()
  const reader=response.body.getReader(), parts: Uint8Array[]=[]
  let bytes=0
  try {
    for (;;) {
      const {done,value}=await reader.read()
      if (done) break
      bytes+=value.byteLength
      if (bytes>262144) throw new Error()
      parts.push(value)
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'))
  } finally { await reader.cancel().catch(()=>{}); reader.releaseLock() }
}
export function createSmtpTransport(o: SmtpOptions, now: () => number) {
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
      // Content resolution can take time; recheck the approval and instruction before handing mail to SMTP.
      let at: number
      try { at=now() } catch { return {kind:'blocked'} }
      if (!Number.isSafeInteger(at) || at<0 || at>=d.approvedUntil || at>=d.instruction.expiresAt) return {kind:'blocked'}
      // Correlation identifier is locally generated, not a remote delivery receipt.
      const id = '<' + messageIdentity(d.tenant,d.id,d.attempts) + '>'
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
    // Positive synthetic Mailpit custody only. Absence, duplicate, malformed or inaccessible evidence stays unknown.
    async reconcile(d: Readonly<Dispatch>): Promise<Result> {
      if (!synthetic || o.inspectMailpit !== true || d.route !== route || d.attempts<1) return {kind:'unknown'}
      const id=messageIdentity(d.tenant,d.id,d.attempts)
      try {
        const url=new URL('http://'+o.host+':8025/api/v1/search')
        url.searchParams.set('query','message-id:'+id)
        url.searchParams.set('limit','2')
        const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(5000),headers:{Accept:'application/json'}})
        const data=await boundedJson(response) as {messages?: {MessageID?:string;From?:{Address?:string};To?:{Address?:string}[]}[];messages_count?:number}
        if (data.messages_count!==1 || !Array.isArray(data.messages) || data.messages.length!==1) return {kind:'unknown'}
        const m=data.messages[0]
        const matching=m?.MessageID===id || m?.MessageID==='<'+id+'>'
        if (!matching || m.From?.Address!==d.instruction.sender || m.To?.length!==1 ||
            m.To[0]?.Address!==d.instruction.recipient) return {kind:'unknown'}
        return {kind:'accepted',reference:'<'+id+'>'}
      } catch { return {kind:'unknown'} }
    }
  }
}
