// 실행: node probe-voice.cjs <CRE_DEALCARD_ROOT>. d322393a의 지정된 조각만 허용.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const sha = s => require('node:crypto').createHash('sha256').update(s).digest('hex');
const root=path.resolve(process.argv[2]||'.');
const ts = require(path.join(root,'node_modules','typescript'));
function snippet(file, a, b, approved) {
  const source=fs.readFileSync(path.join(root,file),'utf8').replaceAll('\r\n','\n');
  const from=source.indexOf(a), to=source.indexOf(b,from+1);
  const code=source.slice(from,to);
  if(from<0||to<from||sha(code)!==approved)throw Error('소스 변경됨. 검사 코드를 대조한 뒤 별도 시험 필요');
  return code.replace('export function','function');
}
const v=snippet('src/domain/magazine/v10-realtime-assembler.ts','const VOICE_ENDING_BANK:','export interface BrokerDealBridgeInput','1fe85176ae030a9b2a766c9e35ae9f19de32b9942a6ce6f30ef8d325e43fd048');
const a=snippet('src/tests/qa/v10-ensemble-batch-and-assembler.test.ts','function sampleAtoms()','function sampleEnsemble(','b5230bdfaa93ac308ea575dfbac66082fecd999bd02e4176bc0622520cd1e324');
const api=vm.runInNewContext(ts.transpile(v+a+'\n;({atoms:sampleAtoms(),style:applyVoicePresetDeterministically,bank:VOICE_ENDING_BANK})',{target:ts.ScriptTarget.ES2022}),{}, {timeout:1500});
const metrics={sourceCommit:"d322393a",fixture:"sampleAtoms",observations:0,changed:0,hangeulBeforeReplacement:0,cases:[]};
for (const role of ["owner","buyer"]) for(const tone of ["positive","neutral","negative"]) for(const preset of ["calm_advisor","yield_focused","field_broker"]) {
  const used=new Set(), glue=[];
  api.atoms.forEach((atom,i)=>{
    const input=atom.actionVariants[role][tone], rendered=api.style(input,preset,i,used);
    metrics.observations++;
    if(input===rendered)return;
    metrics.changed++;
    const ending=api.bank[preset].find(p=>rendered.endsWith(p.phrase));
    if(ending && /[가-힣]$/.test(rendered.slice(0,-ending.phrase.length))){
      metrics.hangeulBeforeReplacement++;
      glue.push(i);
    }
  });
  metrics.cases.push({role,tone,preset,joinedAtZeroBasedIndex:glue});
}
console.log(JSON.stringify(metrics,null,2));
