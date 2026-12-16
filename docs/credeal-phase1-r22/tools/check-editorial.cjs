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
const {evaluateNewsletterEditorialCraft}=local('./src/domain/magazine/editorial-copy-contract.ts');
const {lintNewsletterRecordV2}=local('./src/lib/qa/live-pipeline-v2-linter.ts');
const file=p.resolve(__dirname,'../fixtures/editions.json');
const samples=JSON.parse(fs.readFileSync(file,'utf8'));
if(!samples.synthetic||samples.publicationAllowed)throw new Error('synthetic-only');
for(const e of samples.editions){
 const data={...e,briefing:e.briefingBody,rawCandidateArticles:[],preferredRegions:[],selectedDeals:[],dealComments:{},defaultFontScale:'large',audienceRole:'buyer',toneStance:'neutral',issueDate:samples.asOf};
 const a=evaluateNewsletterEditorialCraft(data,{cadence:e.cadence,strictPlaybookMarkers:true});
 const b=lintNewsletterRecordV2(data);
 console.log(e.id,'advisories:',a.craftAdvisories.length,'lint:',b.length);
 if(a.craftAdvisories.length||b.length){console.error(a.craftAdvisories,b);process.exitCode=1}
}
console.log('Copy and structural rules only. No live source verification, delivery or rendering.');
