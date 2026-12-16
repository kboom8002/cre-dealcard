'use strict';
// Node.js 20+. Offline reference checks. Never imports the application or sends content.
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const dir=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(dir,f),'utf8').replace(/^\uFEFF/,'');
const json=f=>JSON.parse(read(f));
const pack=json('fixtures/editions.json'), ok=json('fixtures/analysis.verified.json');
const hold=json('fixtures/analysis.withheld.json');
const tones={economy_finance:'amber',real_estate:'sky',commercial_trend:'mint',culture_lifestyle:'lavender',tax_wealth:'peach'};
const len=s=>Array.from(s).length;
const reasons=e=>{
 const issues=e.unitIssues, charts=e.monthlyCharts, n=issues.length;
 const errors=[];
 const max=e.cadence==='daily'||e.format==='simple'?3:5;
 if(!['daily','weekly','monthly'].includes(e.cadence)||!['simple','standard'].includes(e.format))errors.push('MODE');
 if(n<3||n>max)errors.push('CARD_COUNT');
 if(charts.length!==(e.cadence==='monthly'?2:0)||new Set(charts.map(c=>c.chartType)).size!==charts.length||
    charts.some(c=>!c.authorityLabel||c.isPlaceholder||c.series.length<2||c.series.some(p=>!Number.isFinite(p.primaryValue))))errors.push('CHART_PAIR');
 if(new Set(issues.map(r=>r.channel)).size!==n||issues.some(r=>!Object.hasOwn(tones,r.channel)||r.memoTone!==tones[r.channel]||(e.cadence==='daily'&&r.channel==='culture_lifestyle')))errors.push('CHANNEL');
 if(issues.some(r=>!r.title||len(r.title)>44||!r.brief||len(r.brief)>96||r.subtitle||r.bullets?.length||!r.evidence||!r.source||r.brief.split(/(?<=[.!?])\s+/u).length!==2||!/[다요죠][.!?]$/u.test(r.brief)))errors.push('COPY');
 const lines=e.briefingBody.split(/\r?\n/);
 if(lines.length!==3||lines.some(l=>!l||len(l)>44||!/[다요죠][.!?]$/u.test(l)))errors.push('BRIEFING');
 if(len(e.headline)<12||len(e.headline)>({daily:23,weekly:30,monthly:35})[e.cadence])errors.push('HEADLINE');
 return errors;
};
assert.equal(pack.synthetic,true);
assert.equal(pack.publicationAllowed,false);
const [d,w,m]=pack.editions;
assert.deepEqual(pack.editions.map(e=>[e.cadence,e.unitIssues.length,e.monthlyCharts.length]),[['daily',3,0],['weekly',4,0],['monthly',5,2]]);
for(const e of pack.editions){
 assert.deepEqual(reasons(e),[],e.id);
 const gold=read('07_GOLDEN_EDITIONS.md');
 for(const line of [e.headline,...e.briefingBody.split('\n'),...e.unitIssues.flatMap(c=>[c.title,c.brief])])assert.ok(gold.includes(line),line);
}
let mutations=0;
function mustFlag(e,change,code){
 const bad=structuredClone(e);change(bad);assert.ok(reasons(bad).includes(code),code);mutations++;
}
mustFlag(d,v=>v.unitIssues.pop(),'CARD_COUNT');
mustFlag(w,v=>v.format='simple','CARD_COUNT');
mustFlag(w,v=>v.unitIssues=[],'CARD_COUNT');
mustFlag(m,v=>v.unitIssues.push(w.unitIssues[0]),'CARD_COUNT');
mustFlag(w,v=>v.unitIssues[1]=v.unitIssues[0],'CHANNEL');
mustFlag(d,v=>v.unitIssues[0]=w.unitIssues[3],'CHANNEL');
mustFlag(d,v=>v.unitIssues[1].memoTone='peach','CHANNEL');
mustFlag(d,v=>v.unitIssues[0].brief='가'.repeat(97),'COPY');
mustFlag(w,v=>v.unitIssues[2].title='가'.repeat(45),'COPY');
mustFlag(d,v=>v.briefingBody+='\n넷째 줄입니다.','BRIEFING');
mustFlag(m,v=>v.monthlyCharts.pop(),'CHART_PAIR');
mustFlag(w,v=>v.monthlyCharts.push(m.monthlyCharts[0]),'CHART_PAIR');
mustFlag(m,v=>v.monthlyCharts.push(m.monthlyCharts[1]),'CHART_PAIR');
mustFlag(m,v=>v.monthlyCharts[0]=v.monthlyCharts[1],'CHART_PAIR');
mustFlag(m,v=>v.monthlyCharts[0].isPlaceholder=true,'CHART_PAIR');
mustFlag(m,v=>v.monthlyCharts[0].series=[],'CHART_PAIR');
const units=100000000, sum=a=>a.reduce((t,v)=>t+v,0);
for(const [key,side] of [['9월','previous'],['10월','current']]){
 const vals=pack.txAmountsEok[key],r=ok[side],series=m.monthlyCharts[0].series.find(pt=>pt.label===key);
 assert.equal(r.count,vals.length);assert.equal(r.count,series.primaryValue);
 assert.equal(r.totalKrw,sum(vals)*units);assert.equal(r.largestKrw,Math.max(...vals)*units);
 assert.ok(series.sample>=3&&series.sample<=series.primaryValue);
}
const diff=(p,c)=>({countDelta:c.count-p.count,totalDeltaKrw:c.totalKrw-p.totalKrw,
 totalDeltaBp:p.totalKrw===0?null:Math.round((c.totalKrw-p.totalKrw)*10000/p.totalKrw),
 exLargestDeltaKrw:Math.min(c.count,p.count)<2?null:(c.totalKrw-c.largestKrw)-(p.totalKrw-p.largestKrw)});
assert.deepEqual(diff(ok.previous,ok.current),ok.result);
assert.equal(diff({count:0,totalKrw:0,largestKrw:0},ok.current).totalDeltaBp,null);
assert.equal(diff({count:1,totalKrw:500,largestKrw:500},ok.current).exLargestDeltaKrw,null);
assert.equal(ok.previous.endExclusive,ok.current.start);
assert.ok(ok.synthetic&&hold.synthetic&&ok.state==='verified'&&hold.state==='withheld'&&hold.current.completeness==='partial');
assert.ok(Object.values(hold.result).every(x=>x===null));
assert.ok(ok.sourceRefs.every(s=>s.rights==='derived_allowed'&&Date.parse(s.knownAt)<=Date.parse(ok.asOf)));
assert.equal(Math.round((m.monthlyCharts[1].series.at(-1).primaryValue-m.monthlyCharts[1].series.at(-2).primaryValue)*100),-10);
assert.equal(Math.round(500*22/24),458);assert.equal(Math.round(490/1100*100),45);
const band=x=>x<30||x>500?null:x<100?1:x<300?2:3;
assert.deepEqual([29,30,100,300,500,501].map(band),[null,1,2,3,3,null]);
const cases=json('tests/acceptance.json'),work=read('08_WORK_PACKETS.md'),qa=read('09_QA_RELEASE.md');
assert.equal(cases.length,72);
assert.equal(new Set(cases.map(t=>t.case)).size,cases.length);
assert.equal(new Set(cases.map(t=>t.work)).size,10);
for(const t of cases)assert.ok(work.includes(t.work)&&work.includes(t.case)&&qa.includes(t.case)&&t.expect.length>0);
for (const f of fs.readdirSync(dir).filter(p=>p.endsWith('.md'))){
 const text=read(f);assert.ok(!text.includes('\uFFFD'),f);
 for (const hit of text.matchAll(/\]\(([^)]+)\)/g)){
  const href=hit[1]; if(/^https?:|^#/i.test(href))continue;
  assert.ok(fs.existsSync(path.join(dir,href.split('#')[0])),f+' -> '+href);
 }
}
console.log('PASS: 3 synthetic editions, 12 cards, 2 charts, '+mutations+' negative format cases, reference arithmetic and internal links.');
console.log('Traceability: 10 work packets / 72 planned product tests. Product tests and live sending NOT executed.');
