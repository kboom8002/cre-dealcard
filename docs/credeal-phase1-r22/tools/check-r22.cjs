'use strict';
// Local reference only. Never calls CREDEAL, a model, a database or a sender.
const assert=require('node:assert/strict'), path=require('node:path'),fs=require('node:fs')
const root=path.resolve(__dirname,'..')
const get=n=>JSON.parse(fs.readFileSync(path.join(root,n),'utf8'))
const plan=get('contracts/slot-plan.json'),run=get('tests/all-acceptance.json')
const expected=new Set(['gbd','seongsu','ybd','mapo','songpa','bundang','cbd','seoul_all'])
assert.deepEqual(new Set(Object.keys(plan.cadences)),new Set(['daily','weekly','monthly']))
for(const [cadence,stages] of Object.entries(plan.cadences)){
 assert.deepEqual(stages.map(s=>s.phase),['all','ensembles'])
 const regions=stages.flatMap(s=>s.regions)
 assert.equal(regions.length,8);assert.deepEqual(new Set(regions),expected)
 const combos=new Set(regions.flatMap(r=>['buyer','owner'].flatMap(role=>['positive','neutral','negative'].map(t=>[cadence,r,role,t].join('/')))))
 assert.equal(combos.size,48)
}
function key(cycle,phase,regions){
 if(!cycle||!['all','ensembles'].includes(phase)||!regions.length||regions.some(r=>!expected.has(r)))throw Error('bad plan')
 return JSON.stringify([cycle,phase,[...new Set(regions)].sort()])
}
const slots=new Set(['01','15','28'].flatMap(day=>plan.cadences.monthly.map(s=>key('monthly/2026-11/2026-12-'+day,s.phase,s.regions))))
assert.equal(slots.size,6)
assert.equal(key('c','all',['ybd','gbd']),key('c','all',['gbd','ybd','gbd']))
assert.throws(()=>key('c','all',['unknown']))
assert.equal(run.length,108)
assert.equal(new Set(run.map(t=>t.case)).size,108)
for(const [prefix,n] of [['T',72],['U',12],['W',24]]){
 for(let i=1;i<=n;i++){
  const t=run.find(v=>v.case===prefix+String(i).padStart(2,'0'))
  assert(t&&t.given&&t.expected&&t.work&&t.verdict==='NOT_RUN')
  assert(fs.readFileSync(path.join(root,'08_WORK_PACKETS.md'),'utf8').includes(t.case),t.case)
 }
}
const src=get('evidence/snapshot-v10.json')
assert.equal(src.commit.slice(0,8),'d1681373')
const rows=Object.values(src.cases)
const sum=f=>rows.reduce((a,r)=>a+f(r),0)
assert.equal(sum(r=>r.briefLengths.length),36)
assert.equal(sum(r=>r.briefLengths.filter(n=>n>96).length),34)
assert.equal(sum(r=>r.briefingLengths.filter(n=>n>44).length),23)
assert.equal(sum(r=>r.charts.filter(c=>c.mode==='reference_benchmark').length),4)
assert(rows.every(r=>r.model==='v10-ensemble-assembler'))
assert.equal(src.all.clusters,12)
console.log('PASS R2.2 kit: 3 x 48 planned edition keys; 6 monthly slot keys; 108 NOT_RUN product cases; v10 fixture 8 editions, 36 cards. No application approval.')
