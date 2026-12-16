'use strict';
// Read-only probe for a trusted CREDEAL checkout, Node 24 + project TypeScript.
// Run from repository root: node <kit>/evidence/check-regions.cjs [path-to-repo]
// No application entrypoint, DB driver, credentials, network, model or delivery calls.
const path=require('node:path'), fs=require('node:fs'), vm=require('node:vm');
const assert=require('node:assert/strict');
const dir=path.resolve(process.argv[2]||process.cwd());
const ts=require('node:module').createRequire(path.join(dir,'package.json'))('typescript');
const date='2026-12-16T00:00:00Z';
class Clock extends Date {constructor(...x){super(...(x.length?x:[date]))} static now(){return Date.parse(date)}}
function read(n){return fs.readFileSync(path.join(dir,'src',n+'.ts'),'utf8')}
const M='domain/magazine/', E='domain/external/', get=n=>read(M+n);
function cut(s,a,b){const i=s.indexOf(a), j=s.indexOf(b,i+1);assert(i>=0&&j>i,'Source changed. Review probe boundaries.');return s.slice(i,j)}
function run(source,imports={},globals={}){
 const out={}, code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(code,{exports:out,Date:Clock,require:key=>{assert(Object.hasOwn(imports,key),'Unexpected import '+key);return imports[key]},...globals},{timeout:3000});
 return out;
}
const channel=run(get('news-channels'));
const prefs=run(get('broker-preferences'),{'./news-channels':channel});
const geo=run(read(E+'collector-regions'));
const active=run(read(E+'active-region-resolver'),{'@/domain/magazine/broker-preferences':prefs});
const types=run(get('v10-ensemble-types'),{'@/domain/external/active-region-resolver':active,'@/domain/external/collector-regions':geo,'@/lib/magazine/kst':run(read('lib/magazine/kst'))});
const facts=run(get('fact-atoms')),deps={'./fact-atoms':facts,'./news-channels':channel,'./broker-preferences':prefs};
const pub=run(get('public-data-stories')+'\nexport {inferPublicStoryRegions};',deps);
const gate=run(get('newsworthiness-gate'),deps);
const rights=run(get('publish-rights-gate'),{...deps,'./quality-gate':{}});
const dossiers=run(get('event-dossier'),deps);
const repo=run(get('v10-ensemble-repository'));
const extractor=run(read(E+'fact-card-extractor'),{'node:crypto':require('node:crypto'),'@/domain/magazine/news-channels':channel,'./collector-regions':geo,'@/domain/magazine/fact-atoms':facts});
const ensure=run(cut(get('newsroom-engine'),'export function ensureFactAtomsOnPool','function buildLintableRecord'),{},extractor);
const v=get('v10-ensemble-batch');
let pool=[];
// Run unchanged functions; stop the actual Layer A body immediately after candidate choice.
const batch=run([
 cut(v,'const ALL_CHANNELS:','const atomChunkResponseSchema'),
 cut(v,'const ALL_MAJOR_REGION_LABELS','function validateAtomAllVariants'),
 cut(v,'function selectRegionAtoms','async function loadMonthlyChartsForRegion'),
 cut(v,'export async function buildVerifiedIssueAtomsBatch','  if (selected.length === 0)'),
 'return {warnings,maxAtoms,passed:newsGatePassed.length,selected:selected.map(i=>i.id)};}',
 'export {selectRegionAtoms,scoreCandidateForCadence,pickBalancedAtomCandidates,ALL_MAJOR_REGION_LABELS};'
].join('\n'),{}, {...pub,...gate,...rights,...dossiers,...repo,...ensure,loadStratifiedExternalNewsPoolFromDb:async()=>pool});
const story=(title,id='new')=>({id,title,publishedAt:date,regions:['gbd'],channel:'real_estate',source:'예시',licenseKind:'gov_notice_fact',summary:''});
const rejects=['서울기술이야기','행복동행석','누구나 클래식','휴먼타운 2.0','한국은행 강원 영동 실물경제 동향'].map((x,i)=>story(x,'noise'+i));
const clean=story('서울 강남 오피스 거래 10건 980억 원');
const gatePass=x=>gate.evaluateCreNewsworthiness(x,{cadence:'daily'}).passed;
const mkRow=(series,region_key,value,period_label='2026Q3')=>({provider:'reb_rone',series_code:'RONE_'+series+'_VACANCY',region_key,period_label,value,unit:'%'});
const rows=[...Object.entries({seoul:10,gbd_gangnamdaero:3.12,gbd_cheongdam:4.2,gbd_sinsa:5.2,seongsu:13,mapo_yongsan:8.13,mapo_mangwon:6,mapo_sinchon:12,songpa_gangdong:6,gangdong_cheonho:8,yongsan_station:7,cbd:8,bundang_pangyo:14}).map(([r,v])=>mkRow('RETAIL',r,v)),
 ...Object.entries({seoul:6,ybd:7,gbd_teheran:5,gbd_nonhyeon_dosan:7,bundang_pangyo:8}).map(([r,v])=>mkRow('OFFICE',r,v)),
 mkRow('RETAIL','cbd',4,'2026Q1')];
function db(data=[],atoms=[]){
 const writes=[],limits=[];
 return {writes,limits,from(table){
  assert(['market_macro_series','newsletter_issue_atoms'].includes(table));
  const macro=table==='market_macro_series',where={};let patch;
  return {select(){return this},eq(k,v){where[k]=v;return this},order(){return this},update(v){patch=v;return this},
   in(k,v){if(macro)return this; writes.push({ids:v,status:patch.quality_status});return Promise.resolve({error:{message:'synthetic write failure'}})},
   async limit(n){if(macro)return {data:data.slice(0,n)};limits.push(n);return {data:atoms.filter(row=>Object.keys(where).every(k=>where[k]===row[k])).slice(0,n)}}};
 }};
}
async function main(){
 const opts={preferredRegions:batch.ALL_MAJOR_REGION_LABELS,cadence:'monthly',includeAllMajorRegions:true,issueDateIso:date};
 const stories=await pub.buildPublicDataCreStories(db(rows),opts);
 const nextWeek=await pub.buildPublicDataCreStories(db(rows),{...opts,issueDateIso:'2026-12-23T00:00:00Z'});
 const flagOnly=await pub.buildPublicDataCreStories(db(rows),{...opts,preferredRegions:[]});
 const [initial,repeat]=[stories,nextWeek].map(list=>ensure.ensureFactAtomsOnPool(list));
 const drift=initial.filter(x=>repeat.some(y=>y.id===x.id&&x.title===y.title&&x.eventClusterId!==y.eventClusterId)).length;
 const by=key=>stories.find(s=>s.id.startsWith('pub-rone-'+key+'-'));
 assert(stories.length>0);
 const geoLabels=['강남','성수','여의도','마포','송파','분당','명동','용산','미지권역'];
 const location=Object.fromEntries(geoLabels.map(x=>[x,{tag:pub.inferPublicStoryRegions(x,'')[0],brokerPreset:types.normalizeV10EnsembleRegionKey([x])}]));
 const older=Array.from({length:61},(_,i)=>({id:'old'+i,cadence:'daily',period_key:'2026-12-15',quality_status:'verified',channel:'real_estate',title:rejects[0].title,fact_line:'예시'}));
 const mock=db([],older);
 const o={cadence:'daily',periodKey:'2026-12-16'};
 pool=rejects.slice(0,1);const zero=await batch.buildVerifiedIssueAtomsBatch(mock,o);
 pool=[...pool,clean];const mixed=await batch.buildVerifiedIssueAtomsBatch(db(),o);
 const a=(id,regions,channel='commercial_trend')=>({id,regions,channel,licenseKind:'public_stat_open',factLine:'통계 예시'});
 const cbd=a('cbdOnly',['cbd']),local=a('gbd',['gbd']),other=a('other',['ybd'],'real_estate');
 const pick=(arr)=>batch.selectRegionAtoms(arr,'gbd',3,'daily').map(x=>x.id);
 const weights=Object.fromEntries(Object.entries({sameDay:clean,future:{...clean,publishedAt:'2026-12-18'},research:{...clean,sourceTier:'research_house',coverageCount:2},quarterly:by('retail-seongsu')}).map(([k,row])=>[k,['daily','weekly','monthly'].map(c=>batch.scoreCandidateForCadence(row,c))]));
 const anomalies={missingApgujeongUsesGangnam:/압구정 3\.12%/.test(by('retail-gbd').title),missingYeonnamUsesHongdae:/연남 8\.13%/.test(by('retail-mapo').title),missingYeongdeungpoHasDefault:/17\.45%/.test(by('office-ybd').title),seongsu13VsSeoul10SaysHalf:/절반 이하/.test(by('retail-seongsu').title),q1ToQ3SaysPreviousQuarter:/전분기/.test(by('retail-cbd').title)};
 const result={scope:'Synthetic offline observation only. A stops immediately after selection, B selector only.',asOf:date,
 gate:{blocked:rejects.filter(x=>!gatePass(x)).length,expectedNoiseCases:rejects.length,validAccepted:gatePass(clean),noPassingInput:{passed:zero.passed,selected:zero.selected},mixedInput:{passed:mixed.passed,selected:mixed.selected}},
 stale:{requestedDay:o.periodKey,onlyAvailableDay:older[0].period_key,available:older.length,queryLimits:mock.limits,attemptedToReject:mock.writes[0]?.ids.length??0,actualWrites:0,warningUnderSimulatedFailure:zero.warnings},
 cadence:{defaultMaxAtoms:zero.maxAtoms,order:['daily','weekly','monthly'],weights,publicCoverage:by('retail-seongsu').coverageCount,publicGeneratedAsPublished:by('retail-seongsu').publishedAt===date},
 areas:{location,storyCount:stories.length,flagWithoutRegionLabels:flagOnly.length,sameStoriesChangedClusterAfterSevenDays:drift,storyRegions:[...new Set(stories.flatMap(x=>x.regions))].sort(),gbdWithAlternative:pick([cbd,local]),gbdSparse:pick([cbd,other]),anomalies}};
 console.log(JSON.stringify(result,null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1});
