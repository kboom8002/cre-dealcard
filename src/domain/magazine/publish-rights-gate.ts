/**
 * src/domain/magazine/publish-rights-gate.ts — 자산×채널 6종 권원 모델 & 단일 발행/공개 프로젝션 게이트 (WP-M1: M1.3~M1.4)
 *
 * Playbook v0.5 & ChatGPT Repo Kit T01~T03, T11, T13, T15, T17 통합:
 * - 일반호 2개 발행 라우트(/api/magazine/issues, /api/magazine/editions/[id]/publish),
 *   정정(correction), 특집(special)이 모두 이 단일 게이트를 공유한다.
 * - KOGL-4, 권원 미확인 기사 본문, 합성 훈련 데이터(synthetic), 폴백 전용 최신호, 무증빙 1인칭 현장 취재는
 *   acknowledged=true 체크로도 우회할 수 없는 422 하드 차단 대상이다.
 * - 공개 프로젝션(projectPublicEditionContent)은 내부 권리/검토 메타를 100% 제거한다.
 */

import { runNewsletterContentSuitabilityGate } from './quality-gate';
import {
  classifyNewsLicenseKind,
  findVerbatimCopyOverlap,
  formatFactAtomsForLlm,
  type ClusterSourceEntry,
  type StructuredFactAtoms,
} from './fact-atoms';

export type AssetLicenseKind =
  | 'public_stat_open'
  | 'gov_notice_fact'
  | 'kogl_type4_restricted'
  | 'publisher_contracted'
  | 'publisher_link_only'
  | 'synthetic_training'
  | 'curated_static_fallback';

export type DeliverySurfaceKind =
  | 'external_llm_input'
  | 'editor_preview'
  | 'public_web'
  | 'commercial_email'
  | 'commercial_kakao'
  | 'syndication';

export interface RightsDecisionEntry {
  assetId: string;
  licenseKind: AssetLicenseKind;
  linkOnlyAllowed?: boolean;
  hasIndependentFactMemo?: boolean;
  factMemo?: string;
  contractRef?: string;
  reviewerId?: string;
  rawSourceExcerpt?: string;
}

export interface RemediationHint {
  fieldPath: string;
  assetId?: string;
  suggestion: string;
}

export interface UnifiedPublishGateInput {
  content: Record<string, unknown>;
  cadence?: 'daily' | 'weekly' | 'monthly' | 'special' | string | null;
  formatMode?: 'standard' | 'simple';
  strictCraftGate?: boolean;
  surface?: DeliverySurfaceKind;
  isCorrection?: boolean;
  /** 발행 컷오버 이전(legacy schemaVersion:1, rightsDecisions 미존재) 수정 없이 단순 재열람인지 여부 (T17) */
  legacyCompatibilityOnly?: boolean;
  /** 증빙 있는 현장 방문 기록 (T15) */
  onsiteRecord?: Record<string, unknown> | null;
  preferredRegions?: string[];
  selectedDealTitles?: string[];
  renderedEmailHtml?: string;
  renderedKakaoSummary?: string;
  /** 저작권 방화벽(L0-NL-13) 원문 문장 직복제 검사용 외부 기사 원문 요약 목록 */
  sourceExcerpts?: ReadonlyArray<{
    id?: string;
    source?: string;
    summary?: string;
    licenseKind?: string;
  }>;
}

export interface UnifiedPublishGateResult {
  passed: boolean;
  httpStatus: 200 | 409 | 422;
  code: string | null;
  hardBlocks: string[];
  reviewWarnings: string[];
  remediationHints: RemediationHint[];
  toneAckRequired: boolean;
}

const INTERNAL_ROOT_KEYS = [
  'rightsDecisions',
  'rights_decisions',
  'rawSourceExcerpts',
  'raw_source_excerpts',
  'internalReviewNotes',
  'internal_review_notes',
  'internalMemo',
  'internal_memo',
  'privateMemo',
  'private_memo',
  'privateReviewMemo',
  'private_review_memo',
  'contractRef',
  'contract_ref',
  'editorUserId',
  'editor_user_id',
  'reviewerId',
  'reviewer_id',
  'claimMap',
  'claim_map',
  'onsiteRecordPrivate',
  'claimIrDebug',
  'criticReport',
  'auditTrail',
  'promptDebug',
  'promptTrace',
  'rawInputs',
  'rawExcerpt',
  'rawArticleBody',
  'sourceRawBody',
] as const;

const INTERNAL_ITEM_KEYS = [
  'rawSourceExcerpt',
  'rawSourceExcerpts',
  'rawExcerpt',
  'rawArticleBody',
  'sourceRawBody',
  'internalReviewNotes',
  'internalMemo',
  'internal_memo',
  'privateMemo',
  'private_memo',
  'privateReviewMemo',
  'private_review_memo',
  'contractRef',
  'reviewerId',
  'reviewer_id',
  'rightsDecisions',
  'licenseKind',
  'editorUserId',
  'claimIrDebug',
  'criticReport',
  'auditTrail',
  'promptTrace',
  'tokensUsed',
  'costUsd',
] as const;

const DEEP_STRIP_KEY_SET = new Set<string>([
  ...INTERNAL_ROOT_KEYS,
  ...INTERNAL_ITEM_KEYS,
]);

function isDisallowedPublicKey(key: string): boolean {
  if (key.startsWith('_')) return true;
  if (DEEP_STRIP_KEY_SET.has(key)) return true;
  return /^(?:internal|private|reviewer|rawSource|rawArticle|rawExcerpt|rawRights|rawDecision|audit|prompt(?:Debug|Trace)|claimIrDebug)/i.test(
    key,
  );
}

function deepStripInternalKeys(value: unknown, depth = 0): unknown {
  if (depth > 12) return value;
  if (Array.isArray(value)) {
    return value.map((el) => deepStripInternalKeys(el, depth + 1));
  }
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (isDisallowedPublicKey(k)) continue;
    out[k] = deepStripInternalKeys(v, depth + 1);
  }
  return out;
}

const UNVERIFIED_ONSITE_CLAIM_PATTERNS: readonly RegExp[] = [
  /직접\s*(?:만나|방문해|찾아가|다녀와|들어보니|확인한\s*결과)/,
  /현장\s*(?:취재|인터뷰)\s*결과/,
  /인근\s*(?:상인|점주|임차인|관리인)(?:분|들)?(?:을|과|께)\s*(?:만나|직접|인터뷰)/,
  /점포주(?:가|에게)\s*직접\s*(?:들은|확인한)/,
];

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function asStr(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

export function inferAssetLicenseKind(item: Record<string, unknown>): AssetLicenseKind | null {
  const explicit = asStr(item.licenseKind || item.license_kind || item.rightsKind);
  if (
    explicit === 'public_stat_open' ||
    explicit === 'gov_notice_fact' ||
    explicit === 'kogl_type4_restricted' ||
    explicit === 'publisher_contracted' ||
    explicit === 'publisher_link_only' ||
    explicit === 'synthetic_training' ||
    explicit === 'curated_static_fallback'
  ) {
    return explicit;
  }
  const sourceMode = asStr(item.sourceMode || item.source_mode);
  if (sourceMode === 'synthetic' || sourceMode === 'synthetic_training' || item.isSynthetic === true) {
    return 'synthetic_training';
  }
  const id = asStr(item.id);
  const kogl = asStr(item.koglType || item.kogl);
  if (kogl === '4' || kogl === 'KOGL-4' || kogl.includes('제4유형')) {
    return 'kogl_type4_restricted';
  }
  if (item.isCuratedFallback === true || id.startsWith('pool-') || /^curated-/i.test(id)) {
    return 'curated_static_fallback';
  }
  return null;
}

/**
 * T01/T02 + Fail-Closed 저작권 방화벽: 외부 LLM 입력 전 권원 필터링.
 * - kogl_type4_restricted, synthetic_training 자산은 모델 입력에서 완전히 제거한다.
 * - 권원 미표기(license === null) 자산도 기본값 Fail-Closed로 `classifyNewsLicenseKind`를 실행해
 *   공공 1차(`gov_notice_fact`/`public_stat_open`)·계약 매체(`publisher_contracted`) 외에는
 *   모두 `publisher_link_only`로 강등하고 원문 본문(summary/body/excerpt/content)을 제거한다.
 * - `publisher_link_only` 자산은 독립 사실 메모 또는 정형 `factAtoms`만 남긴다(둘 다 없으면 빈 문자열).
 */
export function filterPoolForExternalLlmInput<T extends Record<string, unknown>>(
  pool: readonly T[],
): Array<T & { llmFactOnly?: boolean }> {
  const out: Array<T & { llmFactOnly?: boolean }> = [];
  for (const item of pool) {
    if (!isRecord(item)) continue;
    if (item.isCompetitorPr === true || item.is_competitor_pr === true) {
      continue;
    }
    const inferred = inferAssetLicenseKind(item);
    const license: AssetLicenseKind =
      inferred ??
      classifyNewsLicenseKind({
        source: asStr(item.source),
        url: asStr(item.url),
        title: asStr(item.title),
        summary: asStr(item.summary || item.body || item.content),
        sourceTier: asStr(item.sourceTier || item.source_tier),
      });
    if (license === 'kogl_type4_restricted' || license === 'synthetic_training') {
      continue;
    }
    if (license === 'publisher_link_only') {
      const explicitMemo = asStr(item.factMemo || item.independentFactMemo);
      const dossierMemo = asStr(item.dossierMemo);
      const rawAtoms = (item.factAtoms ?? item.fact_atoms) as StructuredFactAtoms | undefined;
      const clusterSources = (item.clusterSources ?? item.cluster_sources) as
        | ClusterSourceEntry[]
        | undefined;
      const atomMemo =
        rawAtoms && typeof rawAtoms === 'object' && rawAtoms.version === 1
          ? formatFactAtomsForLlm(rawAtoms, {
              topicAnchor: asStr(item.title),
              clusterSources: Array.isArray(clusterSources) ? clusterSources : undefined,
            })
          : '';
      const safeFactMemo = explicitMemo || dossierMemo || atomMemo;
      out.push({
        ...item,
        licenseKind: 'publisher_link_only',
        summary: safeFactMemo,
        body: safeFactMemo,
        rawSourceExcerpt: undefined,
        excerpt: undefined,
        content: undefined,
        llmFactOnly: true,
      });
      continue;
    }
    out.push({ ...item, licenseKind: license });
  }
  return out;
}

/**
 * T15: 증빙(`onsiteRecord`) 없이 1인칭 현장 취재·상인 인터뷰를 가장하는 문장을 검출한다.
 */
export function detectUnverifiedOnsiteClaims(
  content: Record<string, unknown>,
  onsiteRecord?: Record<string, unknown> | null,
): string[] {
  const attachedRecord =
    onsiteRecord ??
    (isRecord(content.onsiteRecord) ? content.onsiteRecord : null) ??
    (isRecord(content.onsite_record) ? content.onsite_record : null);
  const hasVerifiedRecord =
    !!attachedRecord &&
    Boolean(asStr(attachedRecord.visitedAt || attachedRecord.date || attachedRecord.buildingId || attachedRecord.memoId));
  if (hasVerifiedRecord) return [];

  const texts: Array<{ slot: string; text: string }> = [];
  for (const key of ['headline', 'briefing', 'ai_briefing', 'theme_body_md'] as const) {
    const val = asStr(content[key]);
    if (val) texts.push({ slot: key, text: val });
  }
  if (isRecord(content.field_note)) {
    for (const [k, v] of Object.entries(content.field_note)) {
      const val = asStr(v);
      if (val) texts.push({ slot: `field_note.${k}`, text: val });
    }
  }
  const issues = Array.isArray(content.unitIssues) ? content.unitIssues : [];
  issues.forEach((u, idx) => {
    if (!isRecord(u)) return;
    for (const f of ['title', 'brief', 'what', 'meaning', 'canonicalBody'] as const) {
      const val = asStr(u[f]);
      if (val) texts.push({ slot: `unitIssues[${idx}].${f}`, text: val });
    }
  });

  const hits: string[] = [];
  for (const { slot, text } of texts) {
    for (const rx of UNVERIFIED_ONSITE_CLAIM_PATTERNS) {
      const m = text.match(rx);
      if (m) {
        hits.push(`${slot}: "${m[0]}" (현장 방문 증빙 onsiteRecord 누락)`);
        break;
      }
    }
  }
  return hits;
}

/**
 * M1.3 단일 발행 승인·권원 게이트.
 * issues / publish / correction / special 모든 발행 경계가 이 함수를 호출한다.
 */
export function evaluateUnifiedPublishGate(
  input: UnifiedPublishGateInput,
): UnifiedPublishGateResult {
  const content = isRecord(input.content) ? input.content : {};
  const cadence = asStr(input.cadence || content.kind || content.edition_type) || 'weekly';
  const hardBlocks: string[] = [];
  const reviewWarnings: string[] = [];
  const remediationHints: RemediationHint[] = [];

  const unitIssues = Array.isArray(content.unitIssues)
    ? content.unitIssues
    : Array.isArray(content.unit_issues)
      ? content.unit_issues
      : [];
  const topNews = Array.isArray(content.topNews) ? content.topNews : [];
  const rightsList = Array.isArray(content.rightsDecisions)
    ? content.rightsDecisions.filter(isRecord)
    : Array.isArray(content.rights_decisions)
      ? content.rights_decisions.filter(isRecord)
      : [];

  const rightsById = new Map<string, Record<string, unknown>>();
  for (const r of rightsList) {
    const id = asStr(r.assetId || r.id);
    if (id) rightsById.set(id, r);
  }

  // 1. 합성/교육 데이터 체크 (isMock, synthetic_training) — T03
  if (isRecord(content.generation) && content.generation.isMock === true) {
    hardBlocks.push('합성(Mock) 생성 데이터는 실제 발행할 수 없습니다.');
  }

  const allItems: Array<{ arrName: 'unitIssues' | 'topNews' | 'rightsDecisions'; index: number; item: Record<string, unknown> }> = [
    ...unitIssues.map((it, i) => ({ arrName: 'unitIssues' as const, index: i, item: isRecord(it) ? it : {} })),
    ...topNews.map((it, i) => ({ arrName: 'topNews' as const, index: i, item: isRecord(it) ? it : {} })),
    ...rightsList.map((it, i) => ({ arrName: 'rightsDecisions' as const, index: i, item: it })),
  ];

  for (const entry of allItems) {
    const it = entry.item;
    const itemId = asStr(it.assetId || it.id);
    const mergedDecision = itemId ? rightsById.get(itemId) : undefined;
    const license =
      inferAssetLicenseKind(it) ??
      (mergedDecision ? inferAssetLicenseKind(mergedDecision) : null);

    if (license === 'synthetic_training') {
      hardBlocks.push(`교육·합성 데이터(${itemId || entry.arrName})는 실발송할 수 없습니다.`);
      remediationHints.push({
        fieldPath: `${entry.arrName}[${entry.index}]`,
        assetId: itemId || undefined,
        suggestion: '합성·시연용 데이터를 제거하고 실거래/공식 기사 데이터로 교체하세요.',
      });
    } else if (license === 'kogl_type4_restricted') {
      hardBlocks.push(`공공누리 제4유형(상업 이용·변경 금지) 자산(${itemId || entry.arrName})은 뉴스레터 본문·사진으로 발행할 수 없습니다.`);
      remediationHints.push({
        fieldPath: `${entry.arrName}[${entry.index}]`,
        assetId: itemId || undefined,
        suggestion: '해당 원문 각색·이미지를 제거하고 독립 추출 사실 메모 또는 원출처 URL 안내로 대체하세요.',
      });
    } else if (license === 'publisher_link_only') {
      const bodyLen = asStr(it.brief || it.canonicalBody || it.summary || it.rawSourceExcerpt).length;
      const hasIndependentMemo =
        Boolean(asStr(it.what || it.factMemo || mergedDecision?.factMemo)) ||
        it.hasIndependentFactMemo === true ||
        mergedDecision?.hasIndependentFactMemo === true;
      const isExplicitLinkOnly = it.linkOnlyMode === true || mergedDecision?.linkOnlyAllowed === true;

      if (bodyLen > 0 && !hasIndependentMemo && !isExplicitLinkOnly) {
        hardBlocks.push(
          `권원 미확인 매체 본문(${itemId || `${entry.arrName}[${entry.index}]`})은 링크 전용 또는 독립 사실 메모로 대체해야 발행할 수 있습니다.`,
        );
        remediationHints.push({
          fieldPath: `${entry.arrName}[${entry.index}]`,
          assetId: itemId || undefined,
          suggestion: '링크 전용 안내 또는 독립 확인 사실 메모(what/factMemo)로 교체하세요.',
        });
      }

      // L0-NL-13: 권원 미확인 매체 원문 문장 직복제(10어절 이상 연속 일치) 차단
      const rawExcerpt = asStr(it.rawSourceExcerpt || mergedDecision?.rawSourceExcerpt);
      const generatedBody = asStr(it.brief || it.canonicalBody || it.summary);
      if (rawExcerpt && generatedBody) {
        const overlap = findVerbatimCopyOverlap(rawExcerpt, generatedBody, 10);
        if (overlap) {
          hardBlocks.push(
            `원문 문장 직복제(저작권 위험 · "${overlap.slice(0, 40)}")가 감지되었습니다(${itemId || `${entry.arrName}[${entry.index}]`}).`,
          );
          remediationHints.push({
            fieldPath: `${entry.arrName}[${entry.index}]`,
            assetId: itemId || undefined,
            suggestion: '언론 원문 문장을 그대로 옮기지 말고 사실·수치만 추려 중개사 고유의 문장으로 새로 작성하세요.',
          });
        }
      }
    }
  }

  // 1.5. 외부 전달 원문 풀(`input.sourceExcerpts`) 대비 본문 전체 직복제(10어절 이상 연속 일치) 차단
  if (Array.isArray(input.sourceExcerpts) && input.sourceExcerpts.length > 0) {
    const generatedTexts: Array<{ slot: string; text: string }> = [];
    for (const k of ['headline', 'briefing', 'ai_briefing'] as const) {
      const v = asStr(content[k]);
      if (v) generatedTexts.push({ slot: k, text: v });
    }
    unitIssues.forEach((u, idx) => {
      if (!isRecord(u)) return;
      const b = asStr(u.brief || u.canonicalBody);
      if (b) generatedTexts.push({ slot: `unitIssues[${idx}].brief`, text: b });
    });

    for (const src of input.sourceExcerpts) {
      if (!src || typeof src.summary !== 'string' || src.summary.trim().length < 20) continue;
      const srcLic = src.licenseKind
        ? inferAssetLicenseKind({ licenseKind: src.licenseKind })
        : classifyNewsLicenseKind({ source: src.source, summary: src.summary });
      if (srcLic === 'public_stat_open' || srcLic === 'gov_notice_fact' || srcLic === 'publisher_contracted') {
        continue;
      }
      for (const gen of generatedTexts) {
        const overlap = findVerbatimCopyOverlap(src.summary, gen.text, 10);
        if (overlap) {
          hardBlocks.push(
            `원문 문장 직복제(저작권 위험 · "${overlap.slice(0, 40)}")가 ${gen.slot}에서 감지되었습니다.`,
          );
          remediationHints.push({
            fieldPath: gen.slot,
            assetId: src.id,
            suggestion: '원문 문장을 10어절 이상 그대로 복사하지 말고 팩트 원자 기준으로 재작성하세요.',
          });
          break;
        }
      }
    }
  }

  // 2. 폴백/정적 큐레이션 예문 1건 이상 포함 시 전 주기 발행 하드 차단 (T03 / W1-CURATED)
  if (!input.legacyCompatibilityOnly && unitIssues.length > 0) {
    const anyFallback = unitIssues.some((it) => {
      if (!isRecord(it)) return false;
      const lic = inferAssetLicenseKind(it);
      return lic === 'curated_static_fallback';
    });
    if (anyFallback) {
      const cadenceKo = cadence === 'daily' ? '일간' : cadence === 'monthly' ? '월간' : '주간';
      hardBlocks.push(
        `${cadenceKo} 최신호에는 기본 예시 기사가 남아 있어 그대로 공개할 수 없습니다. 예시 기사를 빼고 작성하신 브리핑으로 공개하거나 최신 기사를 불러와 주세요.`,
      );
      remediationHints.push({
        fieldPath: 'unitIssues',
        suggestion: '예시 기사를 제거하고 실수집 기사만 남기거나 작성하신 브리핑으로 바로 공개하세요.',
      });
    }
  }

  // 3. 증빙 없는 1인칭 현장 취재·상인 인터뷰 차단 (T15)
  const onsiteHits = detectUnverifiedOnsiteClaims(content, input.onsiteRecord);
  for (const hit of onsiteHits) {
    hardBlocks.push(`증빙 없는 1인칭 현장 취재 표현(${hit})은 발행할 수 없습니다.`);
    remediationHints.push({
      fieldPath: 'onsiteRecord',
      suggestion: '현장 방문 기록(onsiteRecord)을 첨부하거나 1인칭 취재형 문장을 제거하세요.',
    });
  }

  // 4. 콘텐츠 정책 적합성 게이트 위임
  const suitability = runNewsletterContentSuitabilityGate(content, {
    cadence,
    formatMode: input.formatMode,
    strictPlaybookMarkers: input.strictCraftGate === true,
    legacyCompatibilityOnly: input.legacyCompatibilityOnly,
    renderedEmailHtml: input.renderedEmailHtml,
    renderedKakaoSummary: input.renderedKakaoSummary,
  });
  for (const hv of suitability.hardViolations) {
    if (!hardBlocks.includes(hv)) hardBlocks.push(hv);
  }
  for (const rw of suitability.reviewWarnings) {
    if (!reviewWarnings.includes(rw)) reviewWarnings.push(rw);
  }

  // 4.5. 카피 크래프트 오라클 판정 연결 (빈 초안·무소식 공지 제외)
  // - 금지 은유(bannedMetaphorsDetected) 및 간편판 약어 누출은 모든 발행에서 422 차단
  // - strictCraftGate(상용 SPA/발행 검수)에서는 R1-NL-COPY-01~10 전 규칙 미달도 422 차단
  const hasEditorialBody = Boolean(
    asStr(content.headline) || asStr(content.briefing ?? content.ai_briefing),
  );
  const isZeroNewsEdition = Boolean(asStr(content.zeroNewsNotice)) && unitIssues.length === 0;
  if (!input.legacyCompatibilityOnly && hasEditorialBody && !isZeroNewsEdition) {
    const bannedMetaphors = suitability.editorialCraft.bannedMetaphorsDetected ?? [];
    if (bannedMetaphors.length > 0) {
      const msg = `[R1-NL-COPY-09] 금지 은유(${bannedMetaphors.join(', ')})가 포함되어 발행할 수 없습니다.`;
      if (!hardBlocks.includes(msg)) hardBlocks.push(msg);
    }
    if (
      (input.formatMode ?? (asStr(content.format) === 'simple' ? 'simple' : 'standard')) === 'simple' &&
      suitability.editorialCraft.unglossedJargonTerms.length > 0
    ) {
      const msg = `[R1-NL-COPY-04] 간편판 금지 용어(${suitability.editorialCraft.unglossedJargonTerms.join(', ')})가 남았습니다.`;
      if (!hardBlocks.includes(msg)) hardBlocks.push(msg);
    }
    if (input.strictCraftGate === true && !suitability.editorialCraft.passedAllApplicable) {
      for (const adv of suitability.editorialCraft.craftAdvisories) {
        if (!hardBlocks.includes(adv)) hardBlocks.push(adv);
      }
      if (suitability.editorialCraft.craftAdvisories.length === 0) {
        hardBlocks.push(`카피 품질 기준 미달(craftScore=${suitability.editorialCraft.craftScore}점)`);
      }
    }
  }

  // 4.8. R2.2 월간 실측 그래픽 2개(서로 다른 public_db·비플레이스홀더·>=2시점) 발행 게이트
  const rawMonthlyCharts = Array.isArray(content.monthlyCharts)
    ? content.monthlyCharts
    : Array.isArray(content.monthly_charts)
      ? content.monthly_charts
      : null;
  if (cadence === 'monthly' && !input.legacyCompatibilityOnly && rawMonthlyCharts !== null) {
    const validObserved = rawMonthlyCharts.filter((c) => {
      if (!isRecord(c)) return false;
      if (c.isPlaceholder === true) return false;
      const sourceMode = asStr(c.sourceMode);
      if (sourceMode && sourceMode !== 'public_db') return false;
      const hasAuthority = Boolean(asStr(c.authorityLabel) || asStr(c.subtitle));
      const series = Array.isArray(c.series) ? c.series : [];
      return hasAuthority && series.length >= 2;
    });
    const distinctChartTypes = new Set(
      validObserved
        .map((c) => (isRecord(c) ? asStr(c.chartType || c.id || c.title) : ''))
        .filter(Boolean),
    );
    if (rawMonthlyCharts.length !== 2 || validObserved.length !== 2 || distinctChartTypes.size !== 2) {
      hardBlocks.push(
        `[CHART_PAIR_INCOMPLETE] 월간호 발행은 서로 다른 실측(public_db·비플레이스홀더) 통계 그래픽 2개가 필수입니다 (유효 실측 ${validObserved.length}/2개).`,
      );
      remediationHints.push({
        fieldPath: 'monthlyCharts',
        suggestion: '초안 저장은 유지됩니다. 두 개의 실측 지표가 모두 확보될 때까지 발행·발송을 보류하거나 다른 지표를 확인하세요.',
      });
    }
  }

  // 5. WP-M4 톤 서명 검증 (V-66, V-67): 간격=2 또는 매물 동봉+긍정 톤일 때 tone.ack 필수
  const toneMeta = isRecord(content.tone)
    ? content.tone
    : isRecord(content.toneDecision)
      ? content.toneDecision
      : null;
  let toneAckRequired = false;
  if (toneMeta) {
    const gap = typeof toneMeta.gap === 'number' ? toneMeta.gap : 0;
    const applied = asStr(toneMeta.applied || toneMeta.appliedTone);
    const deals = Array.isArray(content.featured_deals)
      ? content.featured_deals
      : Array.isArray(content.dealHighlights)
        ? content.dealHighlights
        : [];
    const ack = isRecord(toneMeta.ack) ? toneMeta.ack : null;
    const hasAck = Boolean(ack && asStr(ack.by) && asStr(ack.at));
    if ((gap >= 2 || (applied === 'positive' && deals.length > 0)) && !hasAck) {
      toneAckRequired = true;
      reviewWarnings.push(
        gap >= 2
          ? '수집된 시장 신호와 요청 톤 간격이 2단계입니다. 근거 확인 서명(tone.ack) 후 발행해 주세요.'
          : '매물 동봉 호수에 긍정 톤이 적용되었습니다. 근거 확인 서명(tone.ack) 후 발행해 주세요.',
      );
    }
  }

  if (hardBlocks.length > 0) {
    return {
      passed: false,
      httpStatus: 422,
      code: 'PUBLISH_RIGHTS_BLOCKED',
      hardBlocks,
      reviewWarnings,
      remediationHints,
      toneAckRequired,
    };
  }

  if (toneAckRequired) {
    return {
      passed: false,
      httpStatus: 409,
      code: 'TONE_ACK_REQUIRED',
      hardBlocks: [],
      reviewWarnings,
      remediationHints,
      toneAckRequired: true,
    };
  }

  return {
    passed: true,
    httpStatus: 200,
    code: null,
    hardBlocks: [],
    reviewWarnings,
    remediationHints: [],
    toneAckRequired: false,
  };
}

function stripInternalKeysFromItem(item: unknown): unknown {
  return deepStripInternalKeys(item, 0);
}

/**
 * M1.4 공개 JSON 화이트리스트 프로젝션 (T13 / R2.2 P05):
 * 공개 행(magazine_issues), 공개 뷰어, 이메일 발송 payload 생성 시
 * 내부 권리 판정·원문 발췌·검수자 ID·비공개 메모·_접두 키를 모든 중첩 깊이에서 재귀 제거한다.
 */
export function projectPublicEditionContent<T extends Record<string, unknown>>(rawContent: T): T {
  const out = deepStripInternalKeys(rawContent, 0) as Record<string, unknown>;

  for (const arrKey of ['unitIssues', 'unit_issues', 'topNews', 'news_pool'] as const) {
    if (Array.isArray(out[arrKey])) {
      out[arrKey] = (out[arrKey] as unknown[]).map(stripInternalKeysFromItem);
    }
  }

  if (isRecord(out.generation)) {
    const gen = { ...out.generation };
    delete gen.promptDebug;
    delete gen.rawInputs;
    out.generation = gen;
  }

  if (isRecord(out.tone)) {
    const toneClone = { ...out.tone };
    delete toneClone.ack;
    out.tone = toneClone;
  }

  return out as T;
}
