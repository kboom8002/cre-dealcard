/**
 * @file src/lib/qa/frontier-council/parse.ts
 * @description Tolerant Web-App Reply Parser (`parseCouncilReply`).
 *   Handles chat greetings, markdown code fences, smart quotes, trailing commas,
 *   provider aliases (`openai` -> `chatgpt`), sealed-holdout persona stripping,
 *   open-ended finding cap (`openEndedMaxFindings`), and PII scrubbing.
 */

import { UX_PPGT_AXES, type BrokerUxPersonaId, type UxPpgtAxisId } from '../broker-ux-ppgt-loop';
import { P_SCORE_SSOT, type FrontierCouncilPolicy } from '../p-score-ssot';
import { scrubTelemetryString } from '../telemetry-scrubber';
import type {
  CouncilArtifactRef,
  CouncilControlScores,
  CouncilFindingInput,
  CouncilNumericClaim,
  CouncilReplyV1,
} from './types';
import {
  COUNCIL_BLIND_SAMPLE_IDS,
  COUNCIL_HUNT_ORIGINS,
  COUNCIL_ROOT_CAUSES,
  COUNCIL_SEALED_HOLDOUT_PERSONAS,
  COUNCIL_SEVERITIES,
  COUNCIL_SURFACE_KINDS,
  COUNCIL_TUNING_PERSONAS,
  IM_POSTURES,
  NEWSLETTER_EDITIONS,
  NEWSLETTER_SECTIONS,
  type CouncilHuntOrigin,
  type CouncilRootCause,
  type CouncilSeverity,
  type CouncilSurfaceKind,
  type FrontierProvider,
  type ImPosture,
  type NewsletterEdition,
  type NewsletterSection,
} from './vocab';

export interface ParseCouncilReplyResult {
  ok: boolean;
  reply: CouncilReplyV1 | null;
  warnings: string[];
  errorKo?: string;
}

const SAFE_DATE_PLACEHOLDER_RE = /\b(20\d{2})-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01]))?\b/g;
const SAFE_NON_JIBUN_DIGIT_WORD_RE = /(금리|관리|정리|미리|자리|유리|대리|수리|마무리|가격)\s+(\d+)/g;

export function scrubCouncilTextPreservingDates(raw: unknown, maxLen = 600): string {
  if (typeof raw !== 'string') return '';
  const savedDates: string[] = [];
  const savedWords: string[] = [];
  const protectedStr = raw
    .replace(/\b3[3-8]\.\d{4,}\b/g, '[LAT]')
    .replace(/\b12[4-9]\.\d{4,}\b/g, '[LNG]')
    .replace(SAFE_DATE_PLACEHOLDER_RE, (m) => {
      const idx = savedDates.length;
      savedDates.push(m);
      return `__ISODATE_${idx}__`;
    })
    .replace(SAFE_NON_JIBUN_DIGIT_WORD_RE, (m) => {
      const idx = savedWords.length;
      savedWords.push(m);
      return `__SAFEWORD_${idx}__`;
    });
  const scrubbed = scrubTelemetryString(protectedStr, maxLen + 64);
  const restored = scrubbed
    .replace(/__SAFEWORD_(\d+)__/g, (_, i) => savedWords[Number(i)] ?? '')
    .replace(/__ISODATE_(\d+)__/g, (_, i) => savedDates[Number(i)] ?? '');
  return restored.slice(0, maxLen);
}

function normalizeJsonLikeString(raw: string): string {
  return raw
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/,\s*([}\]])/g, '$1')
    .trim();
}

function extractCandidateJsonTexts(rawText: string): string[] {
  const candidates: string[] = [];
  const fenceRe = /```(?:json|JSON)?\s*([\s\S]*?)```/g;
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(rawText)) !== null) {
    const inner = m[1].trim();
    if (inner.startsWith('{') || inner.startsWith('[')) {
      candidates.push(inner);
    }
  }
  const firstBrace = rawText.indexOf('{');
  const lastBrace = rawText.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(rawText.slice(firstBrace, lastBrace + 1));
  }
  return candidates;
}

function normalizeProviderAlias(raw: unknown): FrontierProvider | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  if (v === 'claude' || v === 'anthropic') return 'claude';
  if (v === 'chatgpt' || v === 'openai' || v === 'gpt') return 'chatgpt';
  if (v === 'gemini' || v === 'google') return 'gemini';
  return null;
}

function parseArtifactRefValue(rawArtifactRef: unknown): CouncilArtifactRef | undefined {
  if (typeof rawArtifactRef === 'string') {
    const s = rawArtifactRef.trim();
    const imMatch = s.match(/^im:([a-z_]+):(A\d{2})(?::(\d+))?$/i);
    if (imMatch && (IM_POSTURES as readonly string[]).includes(imMatch[1].toLowerCase())) {
      return {
        posture: imMatch[1].toLowerCase() as ImPosture,
        archetype: imMatch[2].toUpperCase(),
        slideIndex: imMatch[3] ? Number(imMatch[3]) : undefined,
      };
    }
    const nlMatch = s.match(/^nl:([a-z_]+):([a-z_]+)$/i);
    if (
      nlMatch &&
      (NEWSLETTER_EDITIONS as readonly string[]).includes(nlMatch[1].toLowerCase()) &&
      (NEWSLETTER_SECTIONS as readonly string[]).includes(nlMatch[2].toLowerCase())
    ) {
      return {
        edition: nlMatch[1].toLowerCase() as NewsletterEdition,
        section: nlMatch[2].toLowerCase() as NewsletterSection,
      };
    }
    return undefined;
  }

  if (rawArtifactRef && typeof rawArtifactRef === 'object' && !Array.isArray(rawArtifactRef)) {
    const a = rawArtifactRef as Record<string, unknown>;
    return {
      posture:
        typeof a.posture === 'string' && (IM_POSTURES as readonly string[]).includes(a.posture)
          ? (a.posture as ImPosture)
          : undefined,
      archetype: typeof a.archetype === 'string' ? a.archetype.trim().toUpperCase() : undefined,
      slideIndex:
        typeof a.slideIndex === 'number' && Number.isFinite(a.slideIndex) ? a.slideIndex : undefined,
      edition:
        typeof a.edition === 'string' &&
        (NEWSLETTER_EDITIONS as readonly string[]).includes(a.edition)
          ? (a.edition as NewsletterEdition)
          : undefined,
      section:
        typeof a.section === 'string' &&
        (NEWSLETTER_SECTIONS as readonly string[]).includes(a.section)
          ? (a.section as NewsletterSection)
          : undefined,
    };
  }

  return undefined;
}

function inferSurfaceKind(rawItem: Record<string, unknown>): CouncilSurfaceKind {
  if (
    typeof rawItem.surfaceKind === 'string' &&
    (COUNCIL_SURFACE_KINDS as readonly string[]).includes(rawItem.surfaceKind)
  ) {
    return rawItem.surfaceKind as CouncilSurfaceKind;
  }
  const art = parseArtifactRefValue(rawItem.artifactRef);
  if (art?.archetype || art?.posture) return 'im_slide';
  if (art?.edition || art?.section) return 'newsletter';
  return 'web';
}

export function parseCouncilReply(
  rawText: string,
  expectedProvider: FrontierProvider,
  policy: FrontierCouncilPolicy = P_SCORE_SSOT.frontierCouncil,
): ParseCouncilReplyResult {
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return {
      ok: false,
      reply: null,
      warnings: [],
      errorKo: '입력된 웹앱 응답이 비어 있습니다.',
    };
  }

  const candidates = extractCandidateJsonTexts(trimmed);
  if (candidates.length === 0) {
    return {
      ok: false,
      reply: null,
      warnings: [],
      errorKo: '응답 원문에서 JSON 블록({ ... })을 찾지 못했습니다.',
    };
  }

  let parsedObj: Record<string, unknown> | null = null;
  let lastErr = '';
  for (const cand of candidates) {
    for (const attempt of [cand.trim(), normalizeJsonLikeString(cand)]) {
      try {
        const res = JSON.parse(attempt);
        if (res && typeof res === 'object' && !Array.isArray(res)) {
          parsedObj = res as Record<string, unknown>;
          break;
        }
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
      }
    }
    if (parsedObj) break;
  }

  if (!parsedObj) {
    return {
      ok: false,
      reply: null,
      warnings: [],
      errorKo: `JSON 구문 해석에 실패했습니다: ${lastErr}`,
    };
  }

  const warnings: string[] = [];
  if (parsedObj.provider !== undefined) {
    const normalizedProv = normalizeProviderAlias(parsedObj.provider);
    if (normalizedProv !== expectedProvider) {
      warnings.push(
        `응답 provider("${String(parsedObj.provider)}")를 슬롯 기준("${expectedProvider}")으로 보정했습니다.`,
      );
    }
  }

  const rawControls =
    parsedObj.controlScores && typeof parsedObj.controlScores === 'object'
      ? (parsedObj.controlScores as Record<string, unknown>)
      : null;
  if (!rawControls) {
    return {
      ok: false,
      reply: null,
      warnings,
      errorKo: '블라인드 반동조 대조군 점수(controlScores: Sample-K/L/M/P)가 누락되었습니다.',
    };
  }

  const controlScores = {} as CouncilControlScores;
  for (const sampleId of COUNCIL_BLIND_SAMPLE_IDS) {
    const num = Number(rawControls[sampleId]);
    if (!Number.isFinite(num)) {
      return {
        ok: false,
        reply: null,
        warnings,
        errorKo: `블라인드 대조군 점수(${sampleId})가 누락되었거나 숫자가 아닙니다.`,
      };
    }
    controlScores[sampleId] = Number(num.toFixed(2));
  }

  const rawFindings = Array.isArray(parsedObj.findings) ? parsedObj.findings : [];
  const findings: CouncilFindingInput[] = [];
  const tuningSet = new Set<string>(COUNCIL_TUNING_PERSONAS);
  const holdoutSet = new Set<string>(COUNCIL_SEALED_HOLDOUT_PERSONAS);
  let openCount = 0;

  for (const item of rawFindings) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      warnings.push('객체가 아닌 findings 원소를 제외했습니다.');
      continue;
    }
    const rec = item as Record<string, unknown>;
    const axis = typeof rec.targetAxisId === 'string' ? rec.targetAxisId.trim() : '';
    if (!(UX_PPGT_AXES as readonly string[]).includes(axis)) {
      warnings.push(`유효하지 않은 targetAxisId("${axis}") 항목을 제외했습니다.`);
      continue;
    }

    const surfaceKind = inferSurfaceKind(rec);
    const routePath =
      typeof rec.routePath === 'string' && rec.routePath.trim()
        ? rec.routePath.trim()
        : undefined;

    const artifactRef = parseArtifactRefValue(rec.artifactRef);

    if (surfaceKind === 'web' && !routePath) {
      warnings.push('web 표면 지적에 routePath가 없어 제외했습니다.');
      continue;
    }

    const huntOrigin: CouncilHuntOrigin =
      typeof rec.huntOrigin === 'string' &&
      (COUNCIL_HUNT_ORIGINS as readonly string[]).includes(rec.huntOrigin)
        ? (rec.huntOrigin as CouncilHuntOrigin)
        : 'taxonomy';

    if (huntOrigin === 'open') {
      if (openCount >= policy.openEndedMaxFindings) {
        warnings.push(
          `오픈엔디드 신종 결손 상한(${policy.openEndedMaxFindings}건) 초과 항목을 제외했습니다.`,
        );
        continue;
      }
      openCount += 1;
    }

    const rootCause: CouncilRootCause =
      typeof rec.rootCause === 'string' &&
      (COUNCIL_ROOT_CAUSES as readonly string[]).includes(rec.rootCause)
        ? (rec.rootCause as CouncilRootCause)
        : 'IMPL_DEFECT';

    const severity: CouncilSeverity =
      typeof rec.severity === 'string' &&
      (COUNCIL_SEVERITIES as readonly string[]).includes(rec.severity)
        ? (rec.severity as CouncilSeverity)
        : 'minor';

    const rawPersonas = Array.isArray(rec.affectedPersonas) ? rec.affectedPersonas : [];
    const filteredPersonas: BrokerUxPersonaId[] = [];
    for (const p of rawPersonas) {
      if (typeof p !== 'string') continue;
      const pid = p.trim();
      if (holdoutSet.has(pid)) {
        warnings.push(`봉인 홀드아웃 페르소나("${pid}") 참조를 제거했습니다.`);
        continue;
      }
      if (tuningSet.has(pid) && !filteredPersonas.includes(pid as BrokerUxPersonaId)) {
        filteredPersonas.push(pid as BrokerUxPersonaId);
      }
    }
    if (filteredPersonas.length === 0) {
      filteredPersonas.push('BRK-UX-01');
    }

    let numericClaim: CouncilNumericClaim | undefined;
    if (rec.numericClaim && typeof rec.numericClaim === 'object' && !Array.isArray(rec.numericClaim)) {
      const nc = rec.numericClaim as Record<string, unknown>;
      const claimedValue = scrubCouncilTextPreservingDates(nc.claimedValue, 120);
      const factId = typeof nc.factId === 'string' ? nc.factId.trim().slice(0, 64) : '';
      const expectedValue =
        typeof nc.expectedValue === 'string'
          ? scrubCouncilTextPreservingDates(nc.expectedValue, 120)
          : undefined;
      if (claimedValue || factId) {
        numericClaim = { claimedValue, factId, expectedValue };
      }
    }

    const selectorRaw =
      typeof rec.selectorOrAnchor === 'string'
        ? rec.selectorOrAnchor
        : typeof rec.selectorOrTestId === 'string'
          ? rec.selectorOrTestId
          : '';

    const titleFallback = routePath ? `${routePath} 개선 제안` : '산출물 품질 개선 제안';

    findings.push({
      surfaceKind,
      routePath,
      artifactRef,
      targetAxisId: axis as UxPpgtAxisId,
      rootCause,
      severity,
      selectorOrAnchor: selectorRaw.trim().slice(0, 140),
      spanQuote: scrubCouncilTextPreservingDates(rec.spanQuote, 320),
      numericClaim,
      affectedPersonas: filteredPersonas,
      huntOrigin,
      titleKo: scrubCouncilTextPreservingDates(rec.titleKo, 160) || titleFallback,
      summaryKo: scrubCouncilTextPreservingDates(rec.summaryKo, 600),
      suggestedFixKo: scrubCouncilTextPreservingDates(rec.suggestedFixKo, 600),
    });
  }

  return {
    ok: true,
    reply: {
      schemaVersion: 'cre-council/1.0',
      provider: expectedProvider,
      modelLabel:
        typeof parsedObj.modelLabel === 'string'
          ? scrubCouncilTextPreservingDates(parsedObj.modelLabel, 100)
          : undefined,
      evaluatedBuild:
        typeof parsedObj.evaluatedBuild === 'string'
          ? parsedObj.evaluatedBuild.trim().slice(0, 80)
          : undefined,
      controlScores,
      findings,
    },
    warnings,
  };
}
