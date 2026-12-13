import { createHash, createHmac, randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createSignedEvidenceVerifier } from '../dist/index.js'
const secret=randomBytes(32), time=1234567890
const verify=createSignedEvidenceVerifier({keys:[{keyId:'test-key',tenantId:'tenant-a',route:'mailpit',secret}],now:()=>time})
const base={schemaVersion:1,tenantId:'tenant-a',dispatchId:'dispatch-1',route:'mailpit',attempt:1,providerEventId:'event-1',kind:'provider-accepted',sourceAt:time}
const messageId=createHash('sha256').update(JSON.stringify([base.tenantId,base.dispatchId,base.attempt])).digest('hex')+'@mailer.invalid'
function signed(fields={},timestamp=String(time)){
  const body=Buffer.from(JSON.stringify({...base,messageId,...fields}))
  return {keyId:'test-key',timestamp,body,signature:createHmac('sha256',secret).update('mailer-evidence-v1\ntest-key\n'+timestamp+'\n').update(body).digest('hex')}
}
test('signed evidence accepts exact tenant, route, timestamp and attempt correlation',async()=>{
  const e=await verify(signed())
  assert.equal(e?.providerEventId,'event-1')
  assert.equal(e?.kind,'provider-accepted')
  assert.equal(e?.messageId,undefined)
})
test('tampering, stale signatures, wrong tenant and wrong correlation fail closed',async()=>{
  const tampered=signed();tampered.body[0]^=1
  assert.equal(await verify(tampered),undefined)
  assert.equal(await verify(signed({},String(time-300001))),undefined)
  assert.equal(await verify(signed({tenantId:'tenant-b'})),undefined)
  assert.equal(await verify(signed({attempt:2})),undefined)
})
