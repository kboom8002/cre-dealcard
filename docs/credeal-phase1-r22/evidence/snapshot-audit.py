"""Reads ONLY the committed newsletter QA snapshot from a trusted local checkout.
python -X utf8 snapshot-audit.py <repo> [git-ref]. No write, network, raw text or contact info."""
from pathlib import Path
import sys, re, json, unicodedata, hashlib, itertools, subprocess
from statistics import median
from collections import Counter
root=Path(sys.argv[1] if len(sys.argv)>1 else '.')
ref=sys.argv[2] if len(sys.argv)>2 else 'd1681373'
def show(*args):
    return subprocess.check_output(['git','-c','core.fsmonitor=false','-C',str(root),*args])
if not re.fullmatch(r'[a-fA-F0-9]{8,40}|HEAD',ref):raise SystemExit('Use a revision hash or HEAD')
sha=show('rev-parse',ref).decode().strip()
source=show('show',sha+':src/lib/qa/live-v2-gen2-snapshot.ts')
raw=source.decode('utf8').split('Live14CaseShowcaseDataset = ',1)[1]
d=json.JSONDecoder().raw_decode(raw)[0]
rows=d['newsletterCases']
def norm(t):return unicodedata.normalize('NFC',t).replace('\r\n','\n').strip()
def key(row):
    s=row['id'].split('-')[-1]
    if not re.fullmatch('[DWM][0-9]+',s): raise ValueError("unknown seed")
    return s
def status(issue):
    tags=' '.join(issue.get('sources') or [])
    return next((k for k in ['R-ONE','ECOS','서울시 문화 공식'] if k in tags),'other')
def summary(es):
    issues=[u for e in es for u in e['unitIssues']]
    briefs=[norm(i['brief']) for i in issues]
    titles=[norm(i['title']) for i in issues]
    clusters=Counter(i['eventClusterId'] for i in issues if i.get('eventClusterId'))
    lengths=[len(b) for b in briefs]
    bb=[len(re.sub(r'^[•]\s*','',norm(l))) for e in es for l in e['briefingBody'].splitlines() if l.strip()]
    return dict(episodes=len(es),cards=len(issues),titles=len(set(titles)),briefs=len(set(briefs)),
        clusters=len(clusters),missingCluster=len(issues)-sum(clusters.values()),clusterFreq=sorted(clusters.values(),reverse=True),
        over96=sum(n>96 for n in lengths),lengths=[min(lengths),median(lengths),max(lengths)],
        overTitle44=sum(len(t)>44 for t in titles),lines=len(bb),linesOver44=sum(x>44 for x in bb),
        hasVacancyInHeadline=sum('공실' in e['headline'] for e in es),
        charts=sum(len(e.get('monthlyCharts') or []) for e in es),sourceLabels=Counter(status(i) for i in issues),
        channelCounts=Counter(i['channel'] for i in issues))
cases={}
for e in rows:
    cs=e['monthlyCharts'] or []
    b=[len(re.sub(r'^[•]\s*','',norm(l))) for l in e['briefingBody'].splitlines() if l.strip()]
    lengths=[len(norm(i['brief'])) for i in e['unitIssues']]
    cases[key(e)]=dict(role=e['audienceRole'],tone=e['toneStance'],regionKey=e['monthlyRegion'],view=e['defaultFontScale'],model=e['modelSlug'],cards=len(lengths),briefLengths=lengths,briefingLengths=b,headlineChars=len(norm(e['headline'])),over96=sum(x>96 for x in lengths),over44=sum(x>44 for x in b),charts=[dict(type=c['chartType'],mode=c.get('sourceMode'),points=len(c['series']),placeholder=c.get('isPlaceholder')) for c in cs])
ids={key(e):set(i['eventClusterId'] for i in e['unitIssues'] if i.get('eventClusterId')) for e in rows}
pairs=[dict(a=a,b=b,shared=len(ids[a]&ids[b]),union=len(ids[a]|ids[b])) for a,b in itertools.combinations(ids,2)]
out=dict(commit=sha,generatedAt=d['generatedAt'],snapshotHash=hashlib.sha256(source).hexdigest(),counts={k:d.get(k) for k in ['liveNewsFetchedCount','dbPoolCount','rssCount','naverApiCount']},
         all=summary(rows),byCadence={c:summary([e for e in rows if e['cadence']==c]) for c in sorted(set(e['cadence'] for e in rows))},cases=cases,pairs=pairs)
print(json.dumps(out,ensure_ascii=False,indent=2))
