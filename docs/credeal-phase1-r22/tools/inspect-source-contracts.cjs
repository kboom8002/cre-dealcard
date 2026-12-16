// 사용법: CRE DealCard 저장소 루트에서 node 경로/inspect-source-contracts.cjs
// 네트워크·DB·환경변수 접근 없는 합성 진단. 실제 저장소의 지정 TypeScript 소스를 메모리에서만 변환한다.
const fs = require("node:fs"), path=require("node:path"), vm=require("node:vm")
const local=require("node:module").createRequire(path.resolve("package.json"))
const ts=local("typescript")
const modules=new Map()
function load(id){
  if (modules.has(id)) return modules.get(id)
  if (id==="node:crypto") return require(id)
  if (id==="src/lib/external/fetch-with-retry") return {fetchWithRetry(){throw Error("offline")}}
  if (id==="src/lib/logger") return {createModuleLogger(){return {info(){},warn(){},error(){}}}}
  if (!/^(src\/domain\/(magazine|external|ontology)|src\/lib\/(external|utils|magazine)|src\/components\/magazine)\/[\w-]+$/.test(id)) throw Error("out of scope "+id)
  const src=fs.readFileSync(id+".ts","utf8")
  const js=ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
  const exp={}; modules.set(id,exp)
  vm.runInNewContext(js,{exports:exp,require:s=>load(s.startsWith(".")?path.posix.join(path.posix.dirname(id),s):s.replace(/^@\//,"src/")),URL,console,process:{env:{DATA_GO_KR_API_KEY:'SYNTHETIC_OFFLINE'}}},{filename:id,timeout:3000})
  return exp
}
async function run(){
  const {loadStratifiedExternalNewsPoolFromDb}=load("src/domain/magazine/external-news-loader")
  const {SupabaseClient}=local("@supabase/supabase-js")
  // 실제 SupabaseClient.prototype.rpc + 가짜 this.rest. 실제 DB 클라이언트 생성·요청 없음.
  const calls=[]
  const fake={rest:{rpc(){calls.push("rpc");return {data:[{}]}}},rpc:SupabaseClient.prototype.rpc,
    from(name){calls.push(name);return this},select(){return this},order(){return this},limit(){return {data:[]}}}
  for(const bind of [false,true]){
    calls.length=0
    if(bind)fake.rpc=fake.rpc.bind(fake)
    await loadStratifiedExternalNewsPoolFromDb(fake,{limit:48,cadence:"daily",includePublicDataStories:false,includeResearchReports:false})
    console.log("rpc bind",bind,"route",calls.join(","))
  }
  const {buildPublicDataCreStories}=load("src/domain/magazine/public-data-stories")
  const vacancy=["seoul","gbd_gangnamdaero","gbd_cheongdam","gbd_sinsa"].map((region_key,i)=>({region_key,provider:"reb_rone",series_code:"RONE_RETAIL_VACANCY",value:4+i,unit:"%",period_label:"2026 Q3"}))
  vacancy.push(...["seoul","ybd"].map((region_key,i)=>({region_key,provider:"reb_rone",series_code:"RONE_OFFICE_VACANCY",value:i?9:4,unit:"%",period_label:"2026 Q3"})))
  const rates=["BOK_CORP_LOAN_NEW","BOK_KTB_3Y","BOK_BASE_RATE"].map((series_code,i)=>({region_key:"national",provider:"bok_ecos",series_code,value:4-i,unit:"%",period_label:"2026-10"}))
  const db={from(){return this},select(){return this},in(){return this},order(){return this},limit(){return {data:[...vacancy,...rates]}}}
  for(const preferredRegions of [[],["강남"],["여의도"]]){
    const cards=await buildPublicDataCreStories(db,{preferredRegions,cadence:"monthly",audienceRole:"buyer",issueDateIso:"2026-12-16T00:00:00+09:00"})
    console.log("preferred",preferredRegions,"stories",cards.map(c=>[c.title,c.summary,c.coverageCount,c.publishedAt]))
  }
  const {isArticleFreshForCadence}=load("src/domain/magazine/news-channels")
  console.log("daily freshness [empty,invalid,year ahead]", ["","invalid","2027-12-16"].map(v=>isArticleFreshForCadence(v,"daily",Date.parse("2026-12-16"))))
  const {syncMolitTransactionsRolling}=load("src/domain/external/molit-tx-etl")
  const mem=new Map()
  const mock={from(){return this},upsert(a){for(const item of a)mem.set(item.tx_fingerprint,item);return this},select(){return {data:[{}]}}}
  for (const [dealAmount,cdealType] of [["800000",""],["800000","O"],["810000",""]]){
    const item={dealAmount,cdealType,buildingAr:600,plottageAr:260,buildingType:"일반",dealYear:2026,dealMonth:10,dealDay:9,umdNm:"시험지역"}
    const response=JSON.stringify({response:{header:{resultCode:"00"},body:{totalCount:1,items:{item:[item]}}}})
    const res=await syncMolitTransactionsRolling(mock,{sigunguCodes:["11680"],yearMonths:["202610"],delayMs:0,fetchImpl:async()=>({ok:true,text:async()=>response})})
    console.log("synthetic input",dealAmount,cdealType||"active","cancel skip",res.excludedCancelled,"active rows",Array.from(mem.values()).filter(r=>!r.cdeal_type).length,"errors",res.errors)
  }
  const {hydrateMonthlyChartsFromRpcRows}=load("src/domain/magazine/monthly-stats-hydration")
  const base={regionKey:"gbd",yearMonth:"2026-10",audienceRole:"buyer",rpcRows:[9,10].map(m=>({ym:"2026-"+String(m).padStart(2,"0"),tx_count:4,gfa_sample_count:4,gfa_median_manwon:4567,land_sample_count:4,land_median_manwon:3456}))}
  for(const bokLoanRates of [rates, [9,10].map(m=>({ym:"2026"+String(m).padStart(2,"0"),periodLabel:"2026."+String(m).padStart(2,"0"),corporateLoanRatePct:4}))]){
    try{const pair=hydrateMonthlyChartsFromRpcRows({...base,bokLoanRates});console.log("chart result",pair.map(s=>s.title))}
    catch(e){console.log("chart error",e.message)}
  }
}
run().catch(e=>{console.error(e);process.exitCode=1})
