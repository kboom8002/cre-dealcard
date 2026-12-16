'use strict';
// Optional adapter for a trusted local CREDEAL checkout, Node.js >= 22.15 and the repository's TypeScript.
// Run this standalone process in the repository root. No DB, .env loading, API or send commands.
const fs=require('node:fs'),p=require('node:path'), {createRequire,registerHooks}=require('node:module');
const repo=p.resolve(process.argv[2]||process.cwd()),base=p.join(repo,'src');
if(typeof registerHooks!=='function'||!fs.existsSync(p.join(base,'domain/magazine/editorial-copy-contract.ts'))){
 console.error('Use a current Node 24 release. Pass the CREDEAL repository root as argument.');process.exit(2);
}
const local=createRequire(p.join(repo,'package.json')),ts=local('typescript');
const {fileURLToPath,pathToFileURL}=require('node:url');
function localSource(f){return f.startsWith(base+p.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile()}
registerHooks({
 resolve(spec,ctx,next){
  if(ctx.parentURL?.startsWith('file:')&&(spec.startsWith('@/')||spec.startsWith('.'))){
   const parent=fileURLToPath(ctx.parentURL);
   if(parent.startsWith(base+p.sep)){
    const file=spec.startsWith('@/')?p.resolve(base,spec.slice(2)):p.resolve(p.dirname(parent),spec);
    for(const f of [file,file+'.ts',p.join(file,'index.ts')])if(localSource(f))return {url:pathToFileURL(f).href,shortCircuit:true,format:'commonjs'};
   }
  }
  return next(spec,ctx);
 },
 load(url,ctx,next){
  if(url.startsWith('file:')&&url.endsWith('.ts')&&localSource(fileURLToPath(url))){
   const source=ts.transpileModule(fs.readFileSync(fileURLToPath(url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
   return {format:'commonjs',source,shortCircuit:true};
  }
  return next(url,ctx);
 }
});

// Synthetic cases using built-in local fixture constructors, never issue an external request.
Object.assign(process.env,{NODE_ENV:"test",NEXT_PUBLIC_SUPABASE_URL:"https://mock.supabase.co",NEXT_PUBLIC_SUPABASE_ANON_KEY:"synthetic",VITEST_USE_LIVE_ENV:"0"});
global.fetch=()=>{throw Error('Offline only')};
const vm=require("node:vm");
const {assembleBrokerEditionFromEnsemble:assemble}=local('./src/domain/magazine/v10-realtime-assembler.ts');
const types=local('./src/domain/magazine/v10-ensemble-types.ts');
const f=fs.readFileSync(p.join(base,'tests/qa/v10-ensemble-batch-and-assembler.test.ts'),'utf8');
const a=f.indexOf("function sampleAtoms()"),b=f.indexOf('describe("v10',a);
if(a<0||b<a)throw Error("Fixture changed");
const model=vm.runInNewContext(ts.transpile(f.slice(a,b)+';({sampleAtoms,sampleEnsemble})',{target:ts.ScriptTarget.ES2022}),{},{timeout:1500});
const period=types.resolvePeriodKeyForCadence("weekly",new Date("2026-12-15T18:00:00Z"));
function probe(id,n=4,patch={},change=x=>x) {
 const e=model.sampleEnsemble({periodKey:period,...patch});
 const pool=model.sampleAtoms().slice(0,n).map(x=>change({...x,cadence:e.cadence,periodKey:e.periodKey}));
 const result=assemble({ensemble:e,atomPool:pool,preferredRegions:['여의도·영등포·당산'],voicePreset:'calm_advisor'});
 const u=result.unitIssues;
 return {id,cadence:e.cadence,cards:u.length,charts:result.monthlyCharts.length,reportedS0:result.meta.s0Violations,
 fallback:result.meta.fallbackToDefaultIssues,over96:u.filter(x=>Array.from(x.brief).length>96).length,
 emptyClaimInputs:pool.filter(x=>!Object.keys(x.claimIr).length).length,
 foreignPeriodSelected:u.filter(x=>pool.find(t=>t.id===x.id&&t.periodKey!==e.periodKey)).length,
 containsInjected:u.some(x=>x.brief.includes('8.77%'))}
}
const rows=[probe("normal_fixture"),probe("one_candidate",1),probe("two_candidates",2),probe("no_pool",0),
probe("monthly_no_charts",4,{cadence:"monthly",periodKey:"2026-11",monthlyCharts:null}),
probe("wrong_period",4,{},x=>({...x,periodKey:'W49-2026'})),
probe("unknown_pct",4,{},x=>x.channel==='commercial_trend'?{...x,factLine:"가람구의 신규 상가 공실률은 8.77%였습니다."}:x)];
console.log(JSON.stringify({scope:"synthetic direct Layer C only; not publication",period,rows},null,2));
