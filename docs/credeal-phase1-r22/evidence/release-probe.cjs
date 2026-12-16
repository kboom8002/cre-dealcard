// Run from a trusted local checkout, with existing project dependencies.
// Synthetic function-level probes only. No calls to the application or DB.
const fs = require("node:fs"), path = require("node:path");
const req = require("node:module").createRequire(path.resolve("package.json"));
const ts = req("typescript");
const stubs = {
  zod:req("zod"),
  "@/lib/logger":{createModuleLogger:()=>({warn(){}})},
  "@/lib/magazine/llm-guard":{callMagazineJson:async()=>{throw Error("fixture offline")}},
  "@/ai/prompts/v9/critic-prompts":{},
  "@/ai/prompts/v9/cre-tax-lease-factsheet":{},
  "./quality-gate":{}, "./fact-atoms":{}
};
const cluster = {parseMarketBriefingBullets:()=>({items:[]})};
stubs["./issue-clustering"]=cluster;
stubs["@/domain/magazine/issue-clustering"]=cluster;
function fromSource(file){
  const src = fs.readFileSync(path.join("src",file+".ts"),"utf8");
  const js = ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports={};
  const take = name=>{if(!Object.hasOwn(stubs,name))throw Error("unmapped import "+name); return stubs[name]};
  new Function("require","exports",js)(take,exports);
  return exports;
}
async function run(){
 const c = fromSource("domain/magazine/claim-ir");
 const claimTests = ["2019년 가상국 기준금리 연 3.25% 동결","가상기업 11조 7,427억 원 시설투자","2028년 2월 기업대출금리 4.55%","신규 지역의 가상 금리 결정 연 2.67%"].map((title,i)=>{
   const e = c.extractIssueClaimEnvelope({title,summary:"",source:"FICTION",licenseKind:"publisher_link_only"},"TEST_"+i,i);
   return {title,claims:e.claims.map(t=>({subject:t.scope.subject,kind:t.metric.metricKind,asOf:t.asOfPeriod}))};
 });
 const p=fromSource("domain/magazine/publish-rights-gate");
 const projected=p.projectPublicEditionContent({unitIssues:[{reviewerId:"CANARY",nested:{reviewerId:"CANARY"}}]});
 const projectionTest={topItemKeyRetained:!!projected.unitIssues[0].reviewerId,nestedKeyRetained:!!projected.unitIssues[0].nested?.reviewerId};
 stubs["@/ai/prompts/v9/editorial-matrix"]=fromSource("ai/prompts/v9/editorial-matrix");
 stubs["@/domain/magazine/visual-budget-v9"]=fromSource("domain/magazine/visual-budget-v9");
 const inv=stubs["@/lib/qa/v9-symmetric-invariants"]=fromSource("lib/qa/v9-symmetric-invariants");
 const issue={id:"TEST",title:"서울 상가 임대 추이",brief:"가상의 상가 공실률은 8.77%입니다. 조사 권역을 확인하세요.",channel:"real_estate",sources:["TEST"]};
 const ground="단위시험용 관측값 없는 근거입니다. "+ "근거에는 관측값이 없습니다. ".repeat(4);
 const snapshot={cadence:"daily",audienceRole:"buyer",toneStance:"neutral",headline:"상권 공실을 점검하세요",briefingBody:"",unitIssues:[issue],groundingContext:ground};
 const count=groundingContext=>inv.checkV9SymmetricInvariants({...snapshot,groundingContext}).filter(v=>v.invariantId==="INV-01" && v.exactQuote==="8.77%").length;
 const groundingTest={independent:count(ground),withGeneratedCopy:count(ground+"\n"+issue.brief)};
 const critic=fromSource("domain/magazine/local-critic-loop");
 const res=await critic.runLocal3PerspectiveCritic({snapshot,slotPlan:{issues:[]},allowedFactsBySlot:{}});
 const rejectedCallsTest={simulatedFailures:3,averageScore:res.averageScore,verifiedFixes:res.verifiedFixes.length};
 console.log(JSON.stringify({claimTests,projectionTest,groundingTest,rejectedCallsTest},null,2));
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
