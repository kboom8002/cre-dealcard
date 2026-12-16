"""저장된 R4 QA 결과만 재집계한다. 원격 요청·발송·원문·URL 출력 없음.
실행: python -X utf8 audit-output.py <cre-dealcard 경로> > outputs-new.json
"""
import sys, json, hashlib, re
from pathlib import Path
from datetime import datetime, timezone, timedelta
from collections import Counter
from statistics import median

base = Path(sys.argv[1]) / ".data"
fingerprints = {}
def read(key, rel):
    data = (base / rel).read_bytes()
    fingerprints[key] = hashlib.sha256(data).hexdigest()
    return json.loads(data.decode("utf-8-sig"))
x = read("snapshot", "qa-live-showcase/live-v2-gen2-dataset.json")
g = read("grounding", "qa-council/live-v2-pack/live-v2-grounding.json")
y = read("council", "qa-council/live-v2-council-latest.json")
d = read("dom", "qa-live-showcase/LIVE_V2_L2_DOM_REPORT.json")
if x["generatedAt"] != g["generatedAt"] or g["evaluatedBuild"] != y["evaluatedBuild"]:
    raise ValueError("기간 또는 빌드가 다른 증거 묶음")
if g["evaluatedBuild"] != "cre-live-v9-nl-r4-81d86c30" or x["generatedAt"] != "2026-12-15T14:46:09.109Z":
    raise ValueError("R4 고정판이 교체됨. 새 실행 전 코드 및 원장 범위 검토 필요")
N = x["newsletterCases"]
I = [i for e in N for i in e["unitIssues"]]
A = [a for e in N for a in e["rawCandidateArticles"]]
S = {r["caseId"]:r for r in y["caseSummaries"]}
D = {r["caseId"]:r for r in d["cases"]}
keys = {e["id"] for e in N}
if not (keys == set(g["selectedCaseIds"]) == set(S) == set(D)) or len(keys)!=8:
    raise ValueError("8종 대조군 구성 불일치")
def source(i):
    if any('공공데이터 분석' in s and 'R-ONE' in s for s in i['sources']):return "rone_label"
    if any('공공데이터 분석' in s and 'ECOS' in s for s in i['sources']):return "ecos_label"
    return "news_label"
def dist(ns):
    return {"min":min(ns),"median":median(ns),"max":max(ns)}
def kst(t):
    return datetime.fromisoformat(t.replace("Z","+00:00")).astimezone(timezone(timedelta(hours=9)))
def age(e,i):
    return (datetime.fromisoformat(e['issueDate']).date()-kst(i['publishedAt']).date()).days
def rows(e):
    issues=e["unitIssues"]
    q=S[e["id"]]
    row={"case":e["id"][-2:],"role":e["audienceRole"],"tone":e["toneStance"],
      "briefings":len(e["briefingBody"].strip().splitlines()),"cards":len(issues),
      "distinct_channels":len({i['channel'] for i in issues}),"deals":len(e["selectedDeals"]),
      "charts":len(e["monthlyCharts"] or []),"sources":Counter(source(i) for i in issues),
      "news_age_kst_days":[age(e,i) for i in issues if source(i)=="news_label"],
      "elapsed_ms":e["latencyMs"],"quorum":q["quorumMeanScore"],"decision":q["quorumStatus"],
      "tier_a":q["tierAPinCount"],"tier_b":q["tierBPinCount"],"surface":D[e['id']]['fontScale']}
    for ch in e['monthlyCharts'] or []:
        seq=ch['series']
        if ch['chartType']=="molit_tx_price_trend":
            row["molit_counts"]=[pt["primaryValue"] for pt in seq]
            row["molit_monthly_price_suppressed"]=[pt.get("secondaryValue") is None for pt in seq]
            row["molit_floor_500m_label"]="5억 이상" in ch["authorityLabel"]
        if ch['chartType']=="bok_loan_rate_cap_spread":
            row["base_period"]=ch["asOf"]
            row["has_provisional_field"]="isProvisional" in ch
            row["has_provisional_label"]="잠정" in ch["authorityLabel"]
            row["rate_spread_pp"]=round(seq[-1]['primaryValue']-seq[-1]['secondaryValue'],2)
    return row
r=[rows(e) for e in N]
generics=["경제·업계 보도"]
clusters=Counter(i['eventClusterId'] for i in I)
tx=[(n,s) for a in r if a["charts"] for n,s in zip(a['molit_counts'],a['molit_monthly_price_suppressed'])]
summary={
 "build":g["evaluatedBuild"],"generated_at_kst":kst(x["generatedAt"]).isoformat(),
 "compiled_at_kst":kst(y["compiledAt"]).isoformat(),"file_sha256":fingerprints,
 "initial_pool":{k:x[k] for k in ("liveNewsFetchedCount","naverApiCount","rssCount","dbPoolCount")},
 "posthoc_evidence_rows":len(A),"posthoc_distinct_ids":len({a['id'] for a in A}),
 "posthoc_db_label":sum(a["fetchOrigin"]=="supabase_db" for a in A),
 "card_to_posthoc_id_matches":sum(i["id"] in {a["id"] for a in e["rawCandidateArticles"]} for e in N for i in e["unitIssues"]),
 "cards":len(I),"channels":Counter(i["channel"] for i in I),"sources":Counter(source(i) for i in I),
 "news_with_url":sum(bool(i.get("url")) and source(i)=="news_label" for i in I),
 "public_with_url":sum(bool(i.get("url")) and source(i)!="news_label" for i in I),
 "news_only_generic":sum(i["sources"]==generics for i in I),
 "any_generic_label":sum(generics[0] in i["sources"] for i in I),
 "must_carry":sum(bool(i.get("mustCarry")) for i in I),
 "event_cluster_count":len(clusters),"cluster_frequencies":sorted(clusters.values(),reverse=True),
 "id_count":len({i["id"] for i in I}),"id_to_multiple_clusters":sum(len({i["eventClusterId"] for i in I if i["id"]==k})>1 for k in set(i["id"] for i in I)),
 "distinct_titles":len({i["title"] for i in I}),"distinct_briefs":len({i["brief"] for i in I}),
 "title_chars":dist([len(i["title"]) for i in I]),"brief_chars":dist([len(i["brief"]) for i in I]),
 "two_sentence_briefs":sum(len(re.split(r"(?<=[.!?])\s+",i["brief"].strip()))==2 for i in I),
 "cover_contains_vacancy":sum("공실" in e["headline"] for e in N),
 "latency_ms":dist([e["latencyMs"] for e in N]),"role":Counter(e["audienceRole"] for e in N),
 "tone":Counter(e["toneStance"] for e in N),"cadence":Counter(e["cadence"] for e in N),
 "combos":len(set((e["cadence"],e["audienceRole"],e["toneStance"]) for e in N)),
 "charts":sum(a["charts"] for a in r),"tx_points":len(tx),"n_below_3":sum(n<3 for n,_ in tx),
 "n_3_to_6":sum(3<=n<=6 for n,_ in tx),"price_display_rule_violations":sum((n<3)!=s for n,s in tx),
 "quorum_mean":y["overallQuorumMean"],"votes":len(y["quorumProviders"]),"results":Counter(z["quorumStatus"] for z in S.values()),
 "tier_a":Counter(z["defectCode"] for z in y["tierAActions"]),"tier_b":Counter(z["defectCode"] for z in y["tierBActions"]),
 "l0":g["l0Summary"],"l2":g["l2Summary"],"l2_mobile":len(d["cases"]),"l2_email":len(d["emailSurfaceAudits"]),
 "l2_desktop":len(d["desktopSanityChecks"]),"cases":r
}
print(json.dumps(summary,ensure_ascii=False,indent=2))
