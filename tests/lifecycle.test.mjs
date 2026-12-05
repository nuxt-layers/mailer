import assert from 'node:assert/strict'
import test from 'node:test'
import { createMailer } from '../dist/index.js'
process.env.NODE_ENV = 'test'
function fixture(result = {kind:'accepted',reference:'synthetic-reference'}) {
  const records = new Map(), events = []
  let count = 0, time = 1000
  const store = {
    async insert(d,e) { const key = d.tenant+':'+d.instruction.idempotencyKey
      const previous = [...records.values()].find(r=>r.tenant+':'+r.instruction.idempotencyKey===key)
      if (previous) { if (previous.deliveryMode!==d.deliveryMode||JSON.stringify(previous.instruction)!==JSON.stringify(d.instruction)) throw Error('conflict'); return structuredClone(previous) }
      records.set(d.id,structuredClone(d));events.push(e);return structuredClone(d) },
    async get(tenant,id) { const d=records.get(id); return d?.tenant===tenant?structuredClone(d):undefined },
    async transition(p,n,e) { if(records.get(p.id)?.revision!==p.revision)return false;records.set(n.id,structuredClone(n));events.push(e);return true },
    async list(tenant) {return [...records.values()].filter(d=>d.tenant===tenant)},
    async due(tenant) {return [...records.values()].filter(d=>d.tenant===tenant)},
    async history(tenant,id) {return events.filter(e=>e.tenant===tenant&&e.dispatchId===id)},
    async pendingEvents(){return []},async acknowledgeEvent(){},
    async getEvidence(){return []},async evidenceOutcome(){return {kind:'unknown'}},async recordEvidence(){throw Error('no verification fixture')},
    async getControl(){return {revision:0,blocked:false}}, async changeControl(){throw Error('not implemented in fixture')}
  }
  const ports = {
    fixtureMode:true,store,now:()=>time,id:()=>String(records.size+1),
    resolveCaller: async ctx=>ctx?{tenantId:ctx,subjectId:'operator',assurance:'fixture'}:undefined,
    decide:async()=>({allowed:true,reason:'fixture'}),
    eligibility:async()=>({route:'synthetic',version:'1',maxAttempts:2,backoffMs:1000,risk:'routine',allowDirect:true,approvedUntil:100000,retentionMs:60000,limits:{admissionsPerMinute:20,attemptsPerMinute:20,maxParallel:2,failureThreshold:3,cooldownMs:1000}}),
    submit:async()=>{count++;return result},reconcile:async()=>({kind:'unknown'}),
    captureControl:async()=>true
  }
  return {service:createMailer(ports),calls:()=>count,advance:v=>{time+=v},ports}
}
const instruction={sender:'service@example.test',recipient:'recipient@example.test',subject:'Synthetic',payloadRef:'fixture',purpose:'test',source:'source',idempotencyKey:'key',expiresAt:10000}
test('stable dispatch replay, protected tenant read, single concurrent submission',async()=>{
  const f=fixture(),s=f.service,d=await s.submitMail('tenant-a',instruction)
  assert.equal((await s.submitMail('tenant-a',instruction)).id,d.id)
  await assert.rejects(s.getDispatch('tenant-b',d.id),{code:'MAIL_NOT_FOUND'})
  const results=await Promise.allSettled([s.dispatchPending('tenant-a',d.id,d.revision),s.dispatchPending('tenant-a',d.id,d.revision)])
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(f.calls(),1)
  assert.equal((await s.getDispatch('tenant-a',d.id)).state,'provider-accepted')
})
test('uncertain outcome prevents blind resend and requires audit for reconciliation',async()=>{
  const f=fixture({kind:'unknown'}),s=f.service,d=await s.submitMail('tenant-a',instruction)
  const unknown=await s.dispatchPending('tenant-a',d.id,d.revision)
  assert.equal(unknown.state,'outcome-unknown')
  await assert.rejects(s.dispatchPending('tenant-a',d.id,unknown.revision),{code:'MAIL_STATE'})
  assert.equal((await s.reconcileAttempt('tenant-a',d.id,unknown.revision,'REVIEW')).state,'outcome-unknown')
  assert.equal(f.calls(),1)
})
test('definitive non-submission is bounded and distinct from provider rejection',async()=>{
  const f=fixture({kind:'retryable'}),s=f.service,d=await s.submitMail('tenant-a',instruction)
  const retry=await s.dispatchPending('tenant-a',d.id,d.revision)
  assert.equal(retry.state,'retryable')
  await assert.rejects(s.dispatchPending('tenant-a',d.id,retry.revision),{code:'MAIL_NOT_DUE'})
  f.advance(1000)
  assert.equal((await s.dispatchPending('tenant-a',d.id,retry.revision)).state,'retry-exhausted')
})
test('external envelope, malformed address and denied caller never submit',async()=>{
  const f=fixture()
  await assert.rejects(f.service.submitMail('tenant-a',{...instruction,recipient:'real@example.com'}),{code:'MAIL_SYNTHETIC_ONLY'})
  await assert.rejects(f.service.submitMail('tenant-a',{...instruction,recipient:'a..b@example.test'}),{code:'MAIL_INVALID'})
  await assert.rejects(f.service.submitMail(null,instruction),{code:'MAIL_DENIED'})
  assert.equal(f.calls(),0)
})

test('direct mode makes one attempt and never queues automatic retry',async()=>{
  const f=fixture({kind:'retryable'}),s=f.service
  const d=await s.sendDirect('tenant-a',instruction)
  assert.equal(d.deliveryMode,'direct')
  assert.equal(d.state,'retry-exhausted')
  assert.equal((await s.sendDirect('tenant-a',instruction)).id,d.id)
  await assert.rejects(s.dispatchPending('tenant-a',d.id,d.revision),{code:'MAIL_MODE'})
  assert.equal(f.calls(),1)
})

test('stale approved policy and high-risk admission without evidence fail closed',async()=>{
  const f=fixture()
  f.ports.eligibility=async()=>({route:'synthetic',version:'1',maxAttempts:2,backoffMs:1000,risk:'routine',approvedUntil:999,retentionMs:60000,limits:{admissionsPerMinute:20,attemptsPerMinute:20,maxParallel:2,failureThreshold:3,cooldownMs:1000}})
  await assert.rejects(f.service.submitMail('tenant-a',instruction),{code:'MAIL_BLOCKED'})
  const g=fixture()
  const policy=await g.ports.eligibility()
  g.ports.eligibility=async()=>({...policy,risk:'high'})
  g.ports.captureControl=async()=>false
  await assert.rejects(g.service.submitMail('tenant-a',instruction),{code:'MAIL_AUDIT_REQUIRED'})
  assert.equal(g.calls(),0)
})
test('early erasure cannot proceed without authoritative privacy decision',async()=>{
  const f=fixture(),s=f.service,d=await s.submitMail('tenant-a',instruction)
  assert.deepEqual(await s.eraseDispatch('tenant-a',d.id,d.revision,'PRIVACY_REQUEST'),{state:'blocked',id:d.id})
})
