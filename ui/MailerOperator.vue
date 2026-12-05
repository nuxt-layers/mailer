<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'

type Row = { id: string; revision: number; state: string; attempts: number; nextAt: number; deliveryMode: 'direct' | 'durable' }
type Evidence = { id: string; kind: string; attempt: number; observedAt: number; sourceAt?: number }
type Snapshot = { readiness: 'transport-reachable' | 'unavailable'; dispatches: Row[] }
const props = defineProps<{
  scopeKey: string
  load: () => Promise<Snapshot>
  loadEvidence?: (id:string) => Promise<Evidence[]>
  cancel?: (id:string,revision:number) => Promise<unknown>
  formatInstant: (epochMs:number) => string
  messages?: Partial<Record<string,string>>
}>()
const defaults: Record<string,string> = {
  title:'Mailer', refresh:'Refresh', loading:'Loading Mailer status', error:'Mailer status unavailable',
  readiness:'Transport readiness', 'transport-reachable':'Transport reachable', unavailable:'Unavailable',
  note:'Transport reachability is not proof of delivery or sender approval.',
  dispatches:'Dispatches', empty:'No permitted dispatches returned.', id:'Reference', state:'State',
  attempts:'Attempts', next:'Next eligible time', mode:'Mode', durable:'Durable', direct:'Direct (one attempt)',
  inspect:'Evidence', cancel:'Cancel pending dispatch', confirm:'Confirm cancellation', back:'Keep dispatch',
  pending:'Cancellation cannot recall mail already submitted.', evidence:'Provider evidence',
  noEvidence:'No permitted evidence returned.', observed:'Observed', source:'Provider time',
  unknown:'Unknown', queued:'Queued', attempting:'Attempting', 'provider-accepted':'Provider accepted (delivery unconfirmed)',
  'provider-rejected':'Provider rejected', retryable:'Retryable', 'retry-exhausted':'Retry exhausted',
  'outcome-unknown':'Outcome unknown', expired:'Expired', cancelled:'Cancelled', 'policy-blocked':'Policy blocked',
  'reported-delivered':'Provider reports delivered (not human receipt)', bounced:'Bounced', complained:'Complaint reported'
}
const t=(key:string)=>props.messages?.[key]??defaults[key]??key
const snapshot=ref<Snapshot>(), selected=ref<Row>(), evidence=ref<Evidence[]>([])
const pendingCancel=ref<Row>(), busy=ref(false), error=ref(false), evidenceLoaded=ref(false)
let generation=0
const rows=computed(()=>snapshot.value?.dispatches??[])
function clearDetail(){selected.value=undefined;evidence.value=[];evidenceLoaded.value=false;pendingCancel.value=undefined}
async function refresh(){
  const n=++generation
  busy.value=true;error.value=false;snapshot.value=undefined;clearDetail()
  try {const value=await props.load();if(n===generation)snapshot.value=value}
  catch {if(n===generation)error.value=true}
  finally {if(n===generation)busy.value=false}
}
async function inspect(row:Row){
  if(!props.loadEvidence)return
  const n=++generation
  selected.value=row;evidence.value=[];pendingCancel.value=undefined;error.value=false;evidenceLoaded.value=false;busy.value=true
  try{const value=await props.loadEvidence(row.id);if(n===generation){evidence.value=value;evidenceLoaded.value=true}}
  catch{if(n===generation)error.value=true}
  finally{if(n===generation)busy.value=false}
}
async function confirmCancel(){
  const row=pendingCancel.value
  if(!row||!props.cancel||busy.value)return
  const n=++generation
  pendingCancel.value=undefined;busy.value=true;error.value=false
  try{await props.cancel(row.id,row.revision);if(n===generation)await refresh()}
  catch{if(n===generation){snapshot.value=undefined;clearDetail();error.value=true;busy.value=false}}
}
function fmt(v:number|undefined){try{return v===undefined?t('unknown'):props.formatInstant(v)}catch{return t('unknown')}}
onMounted(()=>{void refresh()})
watch(()=>props.scopeKey,()=>{void refresh()},{flush:'sync'})
onUnmounted(()=>{generation++;snapshot.value=undefined;clearDetail()})
</script>

<template>
  <section  :aria-label="t('title')" :aria-busy="busy" class="space-y-4 text-pen-base-default">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-xl font-semibold">{{ t('title') }}</h1>
      <button type="button" class="rounded border border-edge-base-default px-3 py-2 focus-visible:outline" :disabled="busy" @click="refresh">{{ t('refresh') }}</button>
    </div>
    <p v-if="busy" role="status">{{ t('loading') }}</p>
    <p v-if="error" role="alert">{{ t('error') }}</p>
    <template v-if="snapshot">
      <dl><dt class="font-semibold">{{ t('readiness') }}</dt><dd>{{ t(snapshot.readiness) }}</dd></dl>
      <p>{{ t('note') }}</p>
      <div class="overflow-x-auto">
        <table class="w-full text-left">
          <caption class="text-left font-semibold">{{ t('dispatches') }}</caption>
          <thead><tr>
            <th scope="col">{{ t('id') }}</th><th scope="col">{{ t('state') }}</th>
            <th scope="col">{{ t('attempts') }}</th><th scope="col">{{ t('next') }}</th><th scope="col">{{ t('mode') }}</th>
            <th scope="col">{{ t('inspect') }}</th><th scope="col">{{ t('cancel') }}</th>
          </tr></thead>
          <tbody>
            <tr v-for="row in rows" :key="row.id" class="border-t border-edge-base-default">
              <td class="break-all p-2">{{ row.id }}</td><td>{{ t(row.state) }}</td>
              <td>{{ row.attempts }}</td><td>{{ fmt(row.nextAt) }}</td><td>{{ t(row.deliveryMode) }}</td>
              <td><button v-if="loadEvidence" type="button" :aria-label="t('inspect')+' '+row.id" :disabled="busy" @click="inspect(row)">{{ t('inspect') }}</button></td>
              <td><button v-if="cancel && ['queued','retryable'].includes(row.state)" type="button" :aria-label="t('cancel')+' '+row.id" :disabled="busy" @click="pendingCancel=row">{{ t('cancel') }}</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="!rows.length">{{ t('empty') }}</p>
      <section v-if="pendingCancel" aria-live="polite" class="rounded border border-edge-base-default p-3">
        <p>{{ t('pending') }} {{ pendingCancel.id }}</p>
        <button type="button" :disabled="busy" @click="confirmCancel">{{ t('confirm') }}</button>
        <button type="button" @click="pendingCancel=undefined">{{ t('back') }}</button>
      </section>
      <section v-if="selected">
        <h2 class="font-semibold">{{ t('evidence') }} — {{ selected.id }}</h2>
        <p v-if="evidenceLoaded && !evidence.length">{{ t('noEvidence') }}</p>
        <ul><li v-for="item in evidence" :key="item.id">{{ t(item.kind) }} · {{ t('attempts') }} {{ item.attempt }} · {{ t('observed') }} {{ fmt(item.observedAt) }} · {{ t('source') }} {{ fmt(item.sourceAt) }}</li></ul>
      </section>
    </template>
  </section>
</template>
