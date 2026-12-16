'use strict';
// Offline reference checks only. This program cannot approve or send a newsletter.
const fs=require('node:fs'),p=require('node:path'),assert=require('node:assert/strict');
const load=f=>JSON.parse(fs.readFileSync(p.resolve(__dirname,'..',f),'utf8'));
const L=s=>Array.from(s.normalize('NFC')).length;
const same=(a,b)=>['period','region','run','policy'].every(k=>a[k]&&a[k]===b[k]);
const unique=a=>new Set(a).size===a.length;
function check(d,at) {
 const errors=new Set(), expect=(ok,id)=>{if(!ok)errors.add(id)};
 const {cards,charts,scope,review:r}=d,n=cards.length;
 expect(n>=3&&n<=(d.cadence==='daily'||d.format==='simple'?3:5),'CARDS');
 expect(d.briefing.length===3&&d.briefing.every(s=>s.trim()&&L(s)<=44),'BULLETS');
 expect(unique(cards.map(c=>c.id))&&unique(cards.map(c=>c.event)),'DUPLICATE');
 expect(Date.parse(d.asOf)<=Date.parse(at)&&Date.parse(at)<Date.parse(d.reviewAfter),'STALE');
 expect(r.required>0&&r.required===r.completed,'INCOMPLETE');
 expect(!r.s0&&!r.s1,'REVIEW');
 expect(d.approvalVersion===d.draftVersion&&d.audienceBound,'BINDING');
 for(const c of cards) {
  expect(same(scope,c.scope),'MIXED');
  expect(c.sourceReady&&c.bound&&c.claimIds.length&&c.rights==='allowed','EVIDENCE');
  expect(!c.manualConflict,'MANUAL');
  expect(c.title.trim()&&c.brief.trim()&&L(c.title)<=44&&L(c.brief)<=96,'COPY');
 }
 expect(charts.length===(d.cadence==='monthly'?2:0)&&unique(charts.map(c=>c.kind))&&unique(charts.map(c=>c.id)),'PAIR');
 for(const c of charts) {
  expect(same(scope,c.scope),'MIXED');
  expect(c.origin==='observed'&&c.points.length>=2&&unique(c.points.map(s=>s.month)),'CHART');
  for(const [idx,v] of c.points.entries()) {
   expect(!idx||v.month>c.points[idx-1].month,'MONTH');
   if(c.kind==='tx')expect(v.n<=v.primary&&(v.n>=3||v.secondary===null),'SAMPLE');
   if(c.kind==='loan')expect(v.secondary!==null,'MONTH');
  }
 }
 if(d.synthetic)errors.add('SYNTHETIC');
 return [...errors].sort();
}
const at='2026-12-03T11:00:00+09:00',base=load('fixtures/assembly.r2.json');
assert.deepEqual(check(base,at),['SYNTHETIC']);
const cases=[
 ['CARDS',x=>x.cards.length=2],['CARDS',x=>x.format='simple'],['DUPLICATE',x=>x.cards[0].event=x.cards[1].event],
 ['MANUAL',x=>x.cards[2].manualConflict=true],['COPY',x=>x.cards[0].brief='가'.repeat(97)],
 ['COPY',x=>x.cards[0].title='가'.repeat(45)],['BULLETS',x=>x.briefing.pop()],
 ['MIXED',x=>x.cards[0].scope.run='other'],['MIXED',x=>x.cards[1].scope.period='2026-09'],
 ['MIXED',x=>x.charts[1].scope.region='wrong'],['MIXED',x=>x.cards[1].scope.policy='other'],
 ['EVIDENCE',x=>x.cards[0].claimIds=[]],['EVIDENCE',x=>x.cards[3].bound=false],
 ['EVIDENCE',x=>x.cards[0].sourceReady=false],['EVIDENCE',x=>x.cards[0].rights='unknown'],
 ['PAIR',x=>x.charts.pop()],['PAIR',x=>x.charts[1].kind='tx'],['CHART',x=>x.charts[0].origin='reference'],
 ['CHART',x=>x.charts[0].points=[]],['MONTH',x=>x.charts[1].points[0].secondary=null],
 ['SAMPLE',x=>x.charts[0].points[2].n=2],['INCOMPLETE',x=>x.review.completed=0],
 ['INCOMPLETE',x=>x.review.completed=2],['REVIEW',x=>x.review.s1=1],['REVIEW',x=>x.review.s0=1],
 ['BINDING',x=>x.audienceBound=false],['BINDING',x=>x.draftVersion='draft3'],
 ['STALE',x=>x.reviewAfter=at]
];
for(const [code,fn] of cases){const x=structuredClone(base);fn(x);assert.ok(check(x,at).includes(code),code)}
const s=load('fixtures/editions.r2.json');
assert.ok(s.synthetic&&!s.publicationAllowed&&s.editions.length===6);
for(const d of s.editions) {
 assert.ok(d.synthetic&&!d.publicationAllowed);
 assert.equal(d.unitIssues.length,d.cadence==='daily'?3:4);
 assert.equal(d.monthlyCharts.length,d.cadence==='monthly'?2:0);
 assert.ok(L(d.headline)<=({daily:23,weekly:30,monthly:35})[d.cadence]);
 const lines=d.briefingBody.split('\n');
 assert.ok(lines.length===3&&lines.every(l=>L(l)<=44));
 assert.ok(unique(d.unitIssues.map(i=>i.channel)));
 for(const u of d.unitIssues)assert.ok(u.claimRef&&L(u.title)<=44&&L(u.brief)<=96&&u.brief.split(/(?<=[.!?])\s+/u).length===2,u.id);
}
for(let i=0;i<6;i+=2) {
 const a=s.editions[i],b=s.editions[i+1];
 assert.deepEqual(a.monthlyCharts,b.monthlyCharts);
 assert.deepEqual(a.unitIssues.map(c=>[c.claimRef,c.title,c.evidence]),b.unitIssues.map(c=>[c.claimRef,c.title,c.evidence]));
}
assert.deepEqual(base.cards.map(x=>x.brief),s.editions[4].unitIssues.map(x=>x.brief));
assert.deepEqual(base.charts.map(c=>c.points.map(x=>[x.primary,x.secondary])),s.editions[4].monthlyCharts.map(c=>c.series.map(x=>[x.primaryValue,x.secondaryValue])));
console.log('PASS: 6 synthetic role editions, 22 cards, paired evidence and charts, synthetic hold, '+cases.length+' negative controls. No release authorization.');
