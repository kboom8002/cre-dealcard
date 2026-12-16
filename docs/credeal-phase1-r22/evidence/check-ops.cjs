// d1681373 read-only baseline. Run from the trusted application repo root.
// No Next server, DB, credentials, providers, HTTP requests or writes. Only JSON goes to stdout.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ts=require(require.resolve('typescript',{paths:[process.cwd()]}));
const read=file=>fs.readFileSync(path.resolve(file),'utf8');
const root='src/domain/magazine/',stem='newsletter-ensemble-batch';
const batch=read(root+'v10-ensemble-batch.ts'), config=JSON.parse(read('vercel.json'));
const transpile=src=>ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const load=(f,deps={})=>{
 const x={exports:{},require:k=>{
   if(!Object.hasOwn(deps,k))throw Error('Unexpected runtime import: '+k);
   return deps[k];
 }};
 vm.runInNewContext(transpile(read(f)),x,{filename:f,timeout:1500});return x.exports;
};
const logger={createModuleLogger:()=>({warn(){},info(){},error(){}})};
const env={isRealProductionRuntime:()=>false};
const cost=load('src/ai/cost-tracker.ts',{'@/lib/logger':logger,'@/lib/env':env});
const kst=load('src/lib/magazine/kst.ts');
const types=load(root+'v10-ensemble-types.ts',{'@/lib/magazine/kst':kst,
 '@/domain/external/active-region-resolver':{},'@/domain/external/collector-regions':{}});
const repo=load(root+'v10-ensemble-repository.ts');
const cron=load('src/lib/security/cron-auth.ts',{'node:crypto':{},'next/server':{},'@/lib/env':env});
const slotRows=new Set();
const memory={from:table=>{
 if(table!=='magazine_cron_runs')throw Error(table);
 return {select:()=>({eq:(k,v)=>({limit:async()=>({data:slotRows.has(v)?[{id:'demo'}]:[],error:null})})}),
   insert:async row=>{slotRows.add(row.run_id);return {error:null}}};
}};
let simulatedClock;
const GET=load('src/app/api/cron/'+stem+'/route.ts',{
 'next/server':{NextResponse:{json:value=>value}},
 '@/lib/supabase/service':{createServiceClient:()=>memory},
 '@/lib/security/cron-auth':{acquireCronIdempotencySlot:cron.acquireCronIdempotencySlot,verifyCronRequest:()=>null},
 '@/lib/magazine/send-flags':{isV10EnsembleBatchEnabled:()=>true},
 '@/domain/magazine/v10-ensemble-types':{...types,resolvePeriodKeyForCadence:c=>types.resolvePeriodKeyForCadence(c,simulatedClock)},
 '@/domain/magazine/v10-ensemble-batch':{runV10EnsembleBatchPipeline:async(_,opts)=>({...opts,atomsVerified:0,ensemblesVerified:0,totalTokens:0,warnings:['SYNTHETIC_EMPTY']})},
 '@/lib/logger':logger
}).GET;
const lines=batch.match(/targetRegions\s*=\s*(Array\.from\(new Set\(\[\.\.\.opts\.regionKeys[^\n;]+\));/);
if(!lines)throw Error('Regional expansion changed. Revalidate this probe before rerunning.');
const expand=regionKeys=>Array.from(vm.runInNewContext(lines[1],{opts:{regionKeys}},{timeout:1000}));
const combos=['AUDIENCE_ROLES','TONE_STANCES'].map(k=>JSON.parse(batch.split('const '+k+':')[1].split('=')[1].split(';')[0]).length).reduce((a,b)=>a*b);
const slots=config.crons.filter(c=>c.path.includes('/'+stem+'?')).map(c=>{
 const params=new URLSearchParams(c.path.split('?')[1]),[m,h,day,month,dow]=c.schedule.split(' ');
 const requested=params.get('regions').split(','),effective=expand(requested);
 const kHour=Number(h)+9;
 return {cadence:params.get('cadence'),phase:params.get('phase'),utc:c.schedule,
  kst:String(kHour%24).padStart(2,'0')+':'+m.padStart(2,'0'),dayOfMonthKst:day,
  weekdayKst:dow==='*'?'*':String((Number(dow)+Math.floor(kHour/24))%7),requested,effective};
});
const byCadence={};
for (const cadence of ['daily','weekly','monthly']){
 const destinations=slots.filter(s=>s.cadence===cadence).flatMap(s=>s.effective);
 const unique=[...new Set(destinations)];
 byCadence[cadence]={plannedRegionCallsIfCovered:destinations.length,distinctOutputKeys:unique.length,
  plannedVariants:destinations.length*combos,uniqueVariants:unique.length*combos,
  repeated:destinations.filter((x,i)=>destinations.indexOf(x)!==i),
  majorLocalNotScheduled:['gbd','seongsu','ybd','mapo','songpa','bundang','cbd'].filter(x=>!unique.includes(x))};
}
async function simulate(){
 const times=[];
 const entries=config.crons.filter(c=>c.path.includes('/'+stem+'?cadence=monthly'));
 for (const day of [1,15,28]){
  for(const s of entries){
   const [m,h]=s.schedule.split(' ');
   simulatedClock=new Date(Date.UTC(2026,11,day,Number(h),Number(m)));
   const searchParams=new URLSearchParams(s.path.split('?')[1]);
   const v=await GET({nextUrl:{searchParams}});
   times.push({day,period:v.periodKey,phase:v.phase,ok:v.ok,outcome:v.skipped||v.warnings[0]});
  }
 }
 const rows=[{id:'old',period_key:'2026-10',cadence:'monthly',quality_status:'verified'}];
 const limits=[];
 const atoms={from:()=>{
  let result=[...rows];
  const q={select:()=>q,order:()=>q,eq:(k,v)=>{result=result.filter(r=>r[k]===v);return q},
    limit:async n=>{limits.push(n);return{data:result.slice(0,n),error:null}}};
  return q;
 }};
 const r=await repo.loadVerifiedIssueAtoms(atoms,{cadence:'monthly',periodKey:'2026-11',limit:80});
 const input=8000,output=2000;
 const usd=(model,a=input,b=output)=>Number(cost.calculateCost(model,a,b).toFixed(6));
 console.log(JSON.stringify({
  scope:'d1681373 offline diagnostic, not a release gate. GET uses an empty fake batch, persisted in-memory slots and fixed dates.',
  maxDuration:config.functions['src/app/api/cron/'+stem+'/route.ts'].maxDuration,slots,byCadence,
  monthSimulation:times,atomLookup:{requested:'2026-11',actual:r.map(a=>a.periodKey),limits},
  estimateOnly:{input,output,localLunaUSD:usd('gpt-6-luna'),localTerraUSD:usd('gpt-6.1-terra'),
   localTerraWith6000Input4000OutputUSD:usd('gpt-6.1-terra',6000,4000)},
  staticTokenSites:{directOuterResponseWrites:(batch.match(/tokensUsed\s*\+=\s*(?:repairRes\.)?response\.tokens/g)||[]).length,
   localRegionWrites:(batch.match(/regionTokens\s*\+=\s*(?:repairRes\.)?response\.tokens/g)||[]).length,
   mergeSites:(batch.match(/tokensUsed\s*\+=\s*res\.regionTokens/g)||[]).length}
 },null,2));
}
simulate().catch(e=>{console.error(e);process.exitCode=1});
