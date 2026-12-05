import { createHmac, timingSafeEqual } from 'node:crypto'
import { MailerError, type VerifiedProviderEvidence } from './core.js'
import { messageIdentity } from './smtp.js'

export interface EvidenceKey { keyId: string; tenantId: string; route: string; secret: Uint8Array }
export interface SignedEvidenceInput { keyId: string; timestamp: string; signature: string; body: Uint8Array }
/** Authenticated bridge protocol, not a claim of compatibility with a specific external provider webhook. */
export function createSignedEvidenceVerifier(options: { keys: readonly EvidenceKey[]; now: () => number; maxSkewMs?: number }) {
  const keys = new Map<string,EvidenceKey>()
  const skew=options.maxSkewMs??300000
  const token=(x: unknown): x is string=>typeof x==='string'&&/^[A-Za-z0-9_.:-]{1,128}$/.test(x)
  if (!Number.isSafeInteger(skew)||skew<1000||skew>300000||!options.keys.length) throw new MailerError('MAIL_EVIDENCE_CONFIG')
  for (const k of options.keys) {
    if (!token(k.keyId)||!token(k.tenantId)||!token(k.route)||k.secret.byteLength!==32||keys.has(k.keyId)) throw new MailerError('MAIL_EVIDENCE_CONFIG')
    if ([...keys.values()].some(v=>Buffer.from(v.secret).equals(Buffer.from(k.secret)))) throw new MailerError('MAIL_EVIDENCE_CONFIG')
    keys.set(k.keyId,{...k,secret:Buffer.from(k.secret)})
  }
  return async (raw: unknown): Promise<VerifiedProviderEvidence|undefined>=>{
    try {
      const i=raw as SignedEvidenceInput
      if (!i||!token(i.keyId)||typeof i.timestamp!=='string'||!/^[0-9]{1,16}$/.test(i.timestamp)||
          typeof i.signature!=='string'||!/^[a-f0-9]{64}$/.test(i.signature)||!(i.body instanceof Uint8Array)||
          i.body.byteLength<1||i.body.byteLength>16384) return
      const k=keys.get(i.keyId), t=Number(i.timestamp), now=options.now()
      if (!k||!Number.isSafeInteger(now)||!Number.isSafeInteger(t)||t<0||Math.abs(now-t)>skew) return
      const body=Buffer.from(i.body)
      const mac=createHmac('sha256',k.secret).update('mailer-evidence-v1\n'+i.keyId+'\n'+i.timestamp+'\n').update(body).digest()
      if (!timingSafeEqual(mac,Buffer.from(i.signature,'hex'))) return
      const p=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body)) as VerifiedProviderEvidence & {schemaVersion?:number;messageId?:string}
      if (!p||p.schemaVersion!==1||p.tenantId!==k.tenantId||p.route!==k.route||!token(p.dispatchId)||!token(p.providerEventId)||
          !Number.isInteger(p.attempt)||p.attempt<1||p.attempt>20||p.messageId!==messageIdentity(p.tenantId,p.dispatchId,p.attempt)||
          !['provider-accepted','provider-rejected','reported-delivered','bounced','complained'].includes(p.kind)||
          (p.sourceAt!==undefined&&(!Number.isSafeInteger(p.sourceAt)||p.sourceAt<0||p.sourceAt>now+skew))) return
      return {tenantId:p.tenantId,dispatchId:p.dispatchId,route:p.route,attempt:p.attempt,providerEventId:p.providerEventId,kind:p.kind,sourceAt:p.sourceAt}
    } catch { return }
  }
}
