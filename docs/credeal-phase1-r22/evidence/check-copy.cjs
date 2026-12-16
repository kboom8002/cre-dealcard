'use strict';
// Run from a trusted d1681373 checkout or pass its root as argument. No DB, application initialization or network.
const fs=require('node:fs'),p=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const root=p.resolve(process.argv[2]||'.'),ts=require(p.join(root,'node_modules/typescript'));
function source(file,expected){
 const text=fs.readFileSync(p.join(root,'src',file),'utf8').replaceAll('\r\n','\n');
 if(crypto.createHash('sha256').update(text).digest('hex')!==expected)throw Error('d1681373 검사 기준과 다른 파일입니다. 변경 내용을 먼저 검토하십시오. '+file);
 return (start,end)=>text.split('\n').slice(start-1,end).join('\n').replace(/^export /gm,'')+'\n';
}
const batch=source('domain/magazine/v10-ensemble-batch.ts','5a67c0e3317711496926d2dbb63d13a4c0d17f13ee8e060a8f557dfa756d7c4c');
const assembler=source('domain/magazine/v10-realtime-assembler.ts','6a9dbde640a136a8c0f1f77d97013cd564ad173ef19b7101a5298cfd5faef184');
const guard=source('lib/magazine/llm-guard.ts','7ad2e5be59abc331c90db8b5515190a448cee5b31a9f80098ce1c1c1d8f62523');
const esc=source('lib/magazine/escape.ts','e3f76a88b12f0dedd801442f43b77c84f8b131a6ad476d1eeaa59904f038c763');
const matrix=source('ai/prompts/v9/editorial-matrix.ts','c75f917c4606f69d3b0766bed3ba4ba374200c7f85034cf98c537dc7c4b9d422');
const fixture=source('tests/qa/v10-ensemble-batch-and-assembler.test.ts','92495dd2d0984da12a2fcabe9cdb0531cd8c75606fd13edabd7a9249a801ba7c');
const lint=source('lib/qa/live-pipeline-v2-linter.ts','bfcafff695f4e0d339561c14fb2b94bfc49e0a0db3db04b4e870fa8203a8a431');
const script=esc(20,57)+guard(107,130)+matrix(33,57)+fixture(29,157)+batch(144,206)+batch(224,227)+assembler(39,98)+assembler(142,176)+
 'function B(regionAtoms,role,stance){'+batch(1032,1055)+'return unitIssuesSnapshot;}\n'+
 'function cover(h,stance){'+batch(1002,1014)+'return fixTrailingPctHeadline(h);}\n'+
 'function clipped(headlineTrim){let hit=false; const push=()=>{hit=true};'+lint(605,610)+' return hit;}\n'+
 'function C(atom,idx,usedEndingIds,ensemble,voicePreset,input){const CHANNEL_FIXED_TONE={};'+assembler(275,304)+'return buildStyledIssueFromAtom(atom,idx,usedEndingIds);}\n'+
 ';({atoms:sampleAtoms(),B,C,cover,clipped,clean:cleanV10Orthography,compact:compactActionForXlarge,voice:applyVoicePresetDeterministically,bank:VOICE_ENDING_BANK})';
const e=vm.runInNewContext(ts.transpile(script,{target:ts.ScriptTarget.ES2022}),{},{timeout:2000});
const repeat=(t)=>Array.from({length:4},()=>t),synthetic=(f,a)=>({...e.atoms[0],factLine:f,actionVariants:{buyer:{neutral:a},owner:{neutral:a}}});
const fact='가람권의 10월 일반 통건물 거래액은 1,100억 원이며, 이 가운데 가장 큰 한 건은 490억 원이었습니다.';
const a1='기존 임차인의 계약 현황을 확인한 뒤 해당 건물의 입주 가능 시기와 원상복구 책임 구분, 임차인별로 정한 인수 조건을 각각 대조해 보세요.';
const compress=(id,action,f=fact)=>{
 const normal=e.C(synthetic(f,action),0,new Set(),{audienceRole:'buyer',toneStance:'neutral'},'calm_advisor',{isXlarge:false}).brief;
 const xl=e.C(synthetic(f,action),0,new Set(),{audienceRole:'buyer',toneStance:'neutral'},'calm_advisor',{isXlarge:true}).brief;
 return {id,fact:f,normal,xl,sameFact:Buffer.from(xl.slice(0,f.length)).equals(Buffer.from(f)),length:[...xl].length,over96:[...xl].length>96};
};
const compact=[
 compress('removable','미리 여러 금융기관에서 대출 조건을 꼼꼼히 비교하고 먼저 상환 시기를 차분히 조정하세요.'),
 compress('target-loss',a1),
 compress('unchanged-long','대출 금리 확정일과 인출일이 다른 경우에 발생하는 추가 부담은 대출 심사 담당 기관에 문의하고 계약금 반환 조건도 서면으로 받아 두세요.'),
 compress('no-change-threshold','입주 전에는 이 건물의 임차인별 계약 만기와 보증금 반환일을 비교하세요.'),
 compress('short','입주 전 계약 만기와 보증금 반환일을 비교하세요.'),
];
const cleaned=[
 '명동 관심 건물의 조건을 살펴 대환 조건을 확인합니다.',
 '한국부동산원 2026년 3분기 상가 조사입니다.',
 '가정 수익률은 연 4.00%입니다.',
 '가상 은행은 정기적으로 대출 조건을 확인합니다.',
 '가상 연구원의 가정 수익률은 연 4.00%입니다.',
 '기존 임차인의 재계약 조건이 달라졌습니다.'
].map(input=>({input,common:e.clean(input),buyer:e.clean(input,'buyer'),owner:e.clean(input,'owner')}));
const cover=['신규 기업대출금리 4.30%','수도권 일반 중소기업 신규 대출 평균 금리 연 4.30%','가람권 10월 오피스 공실률 3.00%'].map(input=>{
 const neutral=e.cover(input,'neutral'),negative=e.cover(input,'negative');
 return {input,neutral,negative,beforeL0:e.clipped(input),afterL0:e.clipped(neutral)};
});
const rotation=['대출 조건을 확인합니다.','대출 조건을 따로 읽어 보세요.'].map(input=>{
 const src=repeat(input).map(x=>synthetic(fact,x));
 const actions=e.B(src,'buyer','neutral').map(x=>x.brief.slice(fact.length+1));
 return {input,actions,distinct:new Set(actions).size};
});
const lock=Object.fromEntries(['buyer','owner'].map(role=>[role,e.B([synthetic('기존 임차인의 재계약 조건이 달라졌습니다.','변경 전 계약서를 읽어 보세요.')],role,'neutral')[0].brief.split('. ')[0]+'.']));
const metrics={inputs:0,changed:0,glue:0,glueSample:null,xlOver96:0,xlFactEqual:0};
for(const role of ['buyer','owner'])for(const tone of ['positive','negative','neutral'])for(const preset of Object.keys(e.bank)){
 const used=new Set(),usedC=new Set();
 e.atoms.forEach((atom,i)=>{
  const input=atom.actionVariants[role][tone],v=e.voice(input,preset,i,used);
  const out=e.C(atom,i,usedC,{audienceRole:role,toneStance:tone},preset,{isXlarge:true}).brief;
  metrics.inputs++;if(input!==v)metrics.changed++;
  if(out.startsWith(atom.factLine+' '))metrics.xlFactEqual++;
  if([...out].length>96)metrics.xlOver96++;
  const suffix=e.bank[preset].find(t=>v.endsWith(t.phrase));
  if(suffix&&/[가-힣]$/.test(v.slice(0,-suffix.phrase.length))){metrics.glue++;metrics.glueSample??=v;}
 });
}
console.log(JSON.stringify({base:'d1681373',scope:'isolated synthetic expressions, no publication',cleaned,lock,cover,rotation,compact,metrics},null,2));
