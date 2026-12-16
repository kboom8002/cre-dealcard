// Run from the CRE DealCard project root with its installed TypeScript.
// Read-only, synthetic input. No fetch, database, runtime config, or model provider.
// Extracted functions are from src/. This is a diagnostic, not an end-to-end test.
"use strict";
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const ts = require(path.resolve("node_modules/typescript"));
const read = p => fs.readFileSync(path.resolve("src/domain",p+".ts"),"utf8");
function moduleOf(file, dependencies={}, names) {
  let source=read(file);
  if(names) {
    const ast=ts.createSourceFile(file+".ts",source,ts.ScriptTarget.Latest,true);
    const parts = ast.statements.filter(node=>ts.isFunctionDeclaration(node)&&names.includes(node.name.text));
    if(parts.length!==names.length) throw Error("Method changed; update probe "+file);
    source = parts.map(n=>n.getText(ast)).join("\n")+"\nexport {"+names.join(",")+"};";
  }
  const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
  const box={exports:{},...dependencies,
    require:id=>{if(Object.hasOwn(dependencies,id))return dependencies[id];throw Error("Unexpected module: "+id)}
  };
  vm.runInNewContext(js,box,{filename:file+".ts",timeout:3000});
  return box.exports;
}
const m="magazine/";
const regions=moduleOf("external/collector-regions");
const presets=moduleOf(m+"monthly-stats-charts");
const labels=moduleOf(m+"v10-ensemble-types",{
  "@/domain/external/active-region-resolver":{},
  "@/domain/external/collector-regions":regions,
  "@/lib/magazine/kst":{}
});
const hydrate=moduleOf(m+"monthly-stats-hydration",{
  "@/domain/ontology/market-defaults":moduleOf("ontology/market-defaults"),
  "@/lib/external/rone-api":{},
  "./monthly-stats-charts":presets,
  "./price-band-filter":{}
});
const dash=moduleOf(m+"monthly-dashboard",{"./event-taxonomy-c1-c8":{}});
const batch=moduleOf(m+"v10-ensemble-batch",{...regions,...labels,...hydrate},
  ["stripAdminRegionCodes","sanitizeMonthlyChartsForReader","loadMonthlyChartsForRegion"]);
const rows=[1,2,3,4,5,6].map(i=>({ym:"2025-0"+i,tx_count:10,gfa_sample_count:10,
  land_sample_count:0,gfa_median_manwon:1000,land_median_manwon:null}));
const macro=[6,5].map(i=>({provider:"bok_ecos",series_code:"BOK_CORP_LOAN_NEW",period_type:"M",period_label:"2025-0"+i,region_key:"national",value:4+i/100,unit:"%",source_citation:"synthetic"}));
const points=macro.map(x=>({ym:x.period_label,periodLabel:x.period_label.replace("-","."),corporateLoanRatePct:x.value})).reverse();
const probe={fixture:"2025-06 synthetic 6x10 transactions; 2 synthetic loan rows; no real data"};
const chartSummary=charts=>charts.map(c=>({type:c.chartType,region:c.regionKey,mode:c.sourceMode,points:c.series.length}));
async function runBatch(region,macroSeries) {
  let codes=null, snapKey=null;
  const mock={
    rpc:(name,args)=>{codes=args.p_sigungu_codes;return Promise.resolve({data:rows})},
    from:()=>({select(){return this},eq(_,key){snapKey=key;return this},order(){return this},limit(){return this},
      maybeSingle(){return Promise.resolve({data:{macro_series:macroSeries,rental_series:[]}})}})
  };
  const charts=await batch.loadMonthlyChartsForRegion(mock,region,"buyer","2025-06");
  return {codes,snapKey,charts:chartSummary(charts)};
}
(async()=>{
  const opts={regionKey:"gbd",yearMonth:"2025-06",rpcRows:rows,includeConstructionCostChart:false};
  try{probe.rawHydrator=chartSummary(hydrate.hydrateMonthlyChartsFromRpcRows({...opts,bokLoanRates:macro}))}
  catch(e){probe.rawHydrator={error:String(e.message)}}
  probe.batchRaw=await runBatch("gbd",macro);
  const direct=hydrate.hydrateMonthlyChartsFromRpcRows({...opts,bokLoanRates:points});
  probe.adaptedControl=chartSummary(direct);
  probe.rateLabel=direct[1]?.subtitle;
  probe.dashboard10=dash.deriveDashboardRowsFromIssues({issues:[],monthlyCharts:direct}).C1;
  const toMail=moduleOf(m+"send-batch",{
    isUuid:()=>true,sanitizeOutboundProse:v=>typeof v==="string"?v:""
  },["hydrateEditionForOutboundEmail"]);
  const mail=await toMail.hydrateEditionForOutboundEmail({from:()=>({
    select(){return this},eq(){return this},
    maybeSingle(){return Promise.resolve({data:{edition_type:"monthly",content:{monthlyCharts:direct}}})}
  })},"11111111-1111-4111-8111-111111111111");
  if(!mail.monthlyCharts?.length) throw Error("Mail projection needs inspection");
  probe.mailProjection={inputPoints:direct.map(c=>c.series.length),
    outputPoints:mail.monthlyCharts.map(c=>c.series?.length??0)};
  const loader=moduleOf(m+"external-news-loader",{...regions},["loadCadenceDigestContextFromDb"]);
  const snap={ym:"2025-06",region_key:"gbd",is_provisional:true,tx_series:[...rows].reverse(),
    macro_series:[{series_code:"BOK_BASE_RATE",period_label:"2025-07",value:3.25},...macro,
       {series_code:"BOK_BASE_RATE",period_label:"2025-06",value:3}]};
  const digest=await loader.loadCadenceDigestContextFromDb({from:()=>({
    select(){return this},in(){return this},order(){return this},limit(){return Promise.resolve({data:[snap]})}
  })},{cadence:"monthly",preferredRegions:["gbd"]});
  probe.digest={sourceProvisional:snap.is_provisional,baseByMonth:{"2025-06":3,"2025-07":3.25},lines:digest.summaryLines};
  probe.regionControl={};
  for(const region of ["gbd","cbd","seongsu","seoul_all","west_gyeonggi","bundang","mapo","ybd","songpa"]){
    const {codes,snapKey,charts}=await runBatch(region,points);
    probe.regionControl[region]={codes,snapKey,returnedChartRegion:charts[0]?.region};
  }
  process.stdout.write(JSON.stringify(probe,null,2)+"\n");
})().catch(e=>{console.error(e); process.exitCode=1});
