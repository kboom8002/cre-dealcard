/**
 * @file src/lib/qa/im-coevolution-l0-linter.ts
 * @description Layer 0 Deterministic Co-Evolution Linter (`L0-IM-01` .. `L0-IM-07`) for Dual-Channel PPTX + Vector PDF IM.
 */

import AdmZip from 'adm-zip';
import { inspectPptxBinary } from '@/assurance/im-harness/observers/pptx-binary-observer';
import { validateEditorialHierarchyAndTautology } from '@/domain/building/mobile-im/pptx/editorial-hierarchy-validator';
import { auditImCopyLexicon } from '@/domain/building/mobile-im/im-copy-lexicon-ssot';
import { checkOutputInvariants, errorsOf } from '@/domain/building/mobile-im/quality/output-invariants';
import { extractPrivateBrokerMemoTokens, type PrivateBrokerMemo } from '@/domain/building/mobile-im/broker-extras';
import { formatPyeong } from '@/lib/utils/area-conversion';
import { LIVE_LAND_SOURCE_LABEL } from '@/domain/building/mobile-im/pptx/binder/data-provenance';
import { auditEgressText } from './frontier-council/egress-guard';
import type { ImV2ExpectedFacts } from './im-v2-cold-holdout-seeds';

export type ImL0RuleId =
  | 'L0-IM-01'
  | 'L0-IM-02'
  | 'L0-IM-03'
  | 'L0-IM-04'
  | 'L0-IM-05'
  | 'L0-IM-06'
  | 'L0-IM-07';

export type ImL0Severity = 'P0' | 'P1';

export interface ImL0Finding {
  ruleId: ImL0RuleId;
  severity: ImL0Severity;
  caseId: string;
  slideIndex?: number;
  message: string;
  evidence?: string;
}

export interface ImV2CaseInputForL0 {
  caseId: string;
  variantKey?: string;
  layoutProfile?: 'v2.0' | 'v2.5';
  posture: string;
  editorialEdition: string;
  pptxBuffer: Buffer;
  htmlText: string;
  pptxSlideCount?: number;
  htmlSlideCount?: number;
  expectedFacts: ImV2ExpectedFacts;
  blindRawBuildingName?: string;
  privateBrokerMemo?: PrivateBrokerMemo | null;
  channelCopySamples?: {
    summaryLead: string;
    summaryPoints: string[];
    narrativePromptExcerpt: string;
    studioThreeTones: Record<string, string>;
  };
}

export interface ImV2L0CaseReport {
  caseId: string;
  variantKey: string;
  p0Count: number;
  p1Count: number;
  findings: ImL0Finding[];
  metrics: {
    pptxSizeBytes: number;
    pptxSlideCount: number;
    htmlSlideCount: number;
    embeddedFontFamilies: string[];
    fntdataCount: number;
  };
}

export interface ImV2L0Report {
  schemaVersion: 'cre-im-v2-l0/1.0';
  evaluatedAt: string;
  totalCases: number;
  p0Count: number;
  p1Count: number;
  passed: boolean;
  cases: ImV2L0CaseReport[];
}

export const KNOWN_REAL_GOLDEN_NEEDLES: readonly string[] = [
  '웰빙프라자',
  '신촌로47번길',
  '보정동',
  '보정권역',
  '기흥구',
  '용인시',
  '죽전역',
  '보정역',
  '서교석',
  'JS부동산중개법인',
  'FM빌딩',
  '서운로6길',
  '서초동',
  '서초권역',
  '양재역',
  '두원빌딩',
  '신반포로47길',
  '잠원동',
  '잠원·신사권역',
  '신사역',
  '논현역',
  '에이치에비뉴호텔',
  '에이치 에비뉴',
  '에이치에비뉴',
  '이화여대길',
  '대현동',
  '이대역',
  '이대점',
  '이대권역',
  '신촌역',
  'ICL빌딩',
  '논현로',
  '신사동',
  '신사·압구정권역',
  '압구정역',
  '을지병원',
  '도산대로',
  '용산구',
  '강남구',
  '서초구',
  '송파구',
  '마포구',
  '영등포구',
];

function extractPptxSlideTextsClean(zip: AdmZip): string[] {
  const slides = zip
    .getEntries()
    .filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.entryName))
    .sort((a, b) => {
      const na = parseInt(a.entryName.match(/(\d+)/)?.[1] ?? '0', 10);
      const nb = parseInt(b.entryName.match(/(\d+)/)?.[1] ?? '0', 10);
      return na - nb;
    });
  return slides.map((e) =>
    e
      .getData()
      .toString('utf8')
      .replace(/<\/a:p>/g, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/[ \t]+/g, ' ')
      .trim(),
  );
}

function extractHtmlSlidesTextClean(html: string): string[] {
  const sections = html.match(/<section\b[^>]*class="im-slide-page[\s\S]*?<\/section>/g) ?? [];
  return sections.map((sec) =>
    sec
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\s+/g, ' ')
      .trim(),
  );
}

export function findSlideHygieneFindings(
  caseId: string,
  channel: string,
  slides: string[],
): ImL0Finding[] {
  const out: ImL0Finding[] = [];
  const push = (
    ruleId: ImL0RuleId,
    severity: ImL0Severity,
    message: string,
    opts?: { slideIndex?: number; evidence?: string },
  ) => {
    out.push({
      ruleId,
      severity,
      caseId,
      ...(opts?.slideIndex != null ? { slideIndex: opts.slideIndex } : {}),
      ...(opts?.evidence ? { evidence: opts.evidence.slice(0, 140) } : {}),
      message,
    });
  };

  const strictDupErrors = errorsOf(
    checkOutputInvariants(slides, { strictDuplicateSentence: true }),
  ).filter((v) => v.id === 'DUPLICATE_SENTENCE');
  for (const v of strictDupErrors) {
    push(
      'L0-IM-06',
      'P1',
      `[${channel}] 동일 슬라이드 내 중복 문장 검출(H-05): "${v.sample}"`,
      { slideIndex: v.unit + 1, evidence: v.sample },
    );
  }

  slides.forEach((txt, idx) => {
    const slideIndex = idx + 1;
    if (txt.includes('보증금 차감 매입가 비중') && txt.includes('보증금 비중')) {
      push(
        'L0-IM-06',
        'P1',
        `[${channel}] 보완 비율 쌍(보증금 차감 매입가 비중 + 보증금 비중) 동시 출력(H-01)`,
        { slideIndex, evidence: '보증금 차감 매입가 비중 / 보증금 비중' },
      );
    }
    const vacantCount = (txt.match(/전\s*층\s*공실/g) ?? []).length;
    if (vacantCount >= 3) {
      push(
        'L0-IM-06',
        'P1',
        `[${channel}] '전 층 공실' 문구 ${vacantCount}회 과다 반복(H-03)`,
        { slideIndex, evidence: `전 층 공실 × ${vacantCount}` },
      );
    }
    const ndaCount = (txt.match(/NDA\s*후\s*공개/g) ?? []).length;
    if (ndaCount >= 3) {
      push(
        'L0-IM-06',
        'P1',
        `[${channel}] 'NDA 후 공개' 꼬리표 ${ndaCount}회 과다 반복(H-04)`,
        { slideIndex, evidence: `NDA 후 공개 × ${ndaCount}` },
      );
    }
    const kickerDupMatch = txt.match(/제\d+장\s*·\s*([가-힣A-Za-z0-9\s]{2,20})\s+\1/);
    if (kickerDupMatch) {
      push(
        'L0-IM-06',
        'P1',
        `[${channel}] 장 번호 키커와 제목 중복('${kickerDupMatch[1].trim()}')(H-06)`,
        { slideIndex, evidence: kickerDupMatch[0].trim() },
      );
    }
    if (/운영비\s*차감\s*전/.test(txt) && /(?:^|[^가-힣])순수익률/.test(txt) && !/순영업소득|NOI/.test(txt)) {
      push(
        'L0-IM-03',
        'P1',
        `[${channel}] 운영비 차감 전 기준에 '순수익률' 명칭 오용(H-09)`,
        { slideIndex, evidence: '운영비 차감 전 + 순수익률' },
      );
    }
  });
  return out;
}

export async function lintImV2Case(input: ImV2CaseInputForL0): Promise<ImV2L0CaseReport> {
  const findings: ImL0Finding[] = [];
  const labelId = input.variantKey || input.caseId;

  const pushFinding = (ruleId: ImL0RuleId, severity: ImL0Severity, message: string, opts?: { slideIndex?: number; evidence?: string }) => {
    findings.push({
      ruleId,
      severity,
      caseId: labelId,
      ...(opts?.slideIndex != null ? { slideIndex: opts.slideIndex } : {}),
      ...(opts?.evidence ? { evidence: opts.evidence.slice(0, 140) } : {}),
      message,
    });
  };

  let zip: AdmZip;
  try {
    zip = new AdmZip(input.pptxBuffer);
  } catch (err: any) {
    pushFinding('L0-IM-01', 'P0', `PPTX ZIP 파싱 실패: ${err?.message || String(err)}`);
    return {
      caseId: input.caseId,
      variantKey: labelId,
      p0Count: 1,
      p1Count: 0,
      findings,
      metrics: {
        pptxSizeBytes: input.pptxBuffer.length,
        pptxSlideCount: 0,
        htmlSlideCount: 0,
        embeddedFontFamilies: [],
        fntdataCount: 0,
      },
    };
  }

  const pptxSlidesText = extractPptxSlideTextsClean(zip);
  const htmlSlidesText = extractHtmlSlidesTextClean(input.htmlText);
  const pptxSlideCount = input.pptxSlideCount ?? pptxSlidesText.length;
  const htmlSlideCount = input.htmlSlideCount ?? htmlSlidesText.length;

  // ── L0-IM-01: OOXML Embedded Font & Byte Integrity ──────────────────────
  const presXmlEntry = zip.getEntry('ppt/presentation.xml');
  const presXml = presXmlEntry ? presXmlEntry.getData().toString('utf8') : '';
  const fntEntries = zip
    .getEntries()
    .filter((e) => /^ppt\/fonts\/font\d+\.fntdata$/.test(e.entryName));
  const embeddedFontFamilies: string[] = [];
  for (const m of presXml.matchAll(/<p:font\s+typeface="([^"]+)"/g)) {
    if (m[1] && !embeddedFontFamilies.includes(m[1])) embeddedFontFamilies.push(m[1]);
  }

  if (!presXml.includes('embedTrueTypeFonts="1"') || !presXml.includes('<p:embeddedFontLst>')) {
    pushFinding('L0-IM-01', 'P0', 'OOXML <p:embeddedFontLst> 또는 embedTrueTypeFonts="1" 누락');
  }
  if (presXml.includes('charset="129"')) {
    pushFinding('L0-IM-01', 'P0', '금지된 unsigned charset="129" 검출 (PowerPoint COM 로드 실패 원인, "-127" 필수)');
  }
  if (fntEntries.length === 0) {
    pushFinding('L0-IM-01', 'P0', 'ppt/fonts/*.fntdata 네이티브 임베딩 폰트 바이너리 0건');
  } else {
    for (const fe of fntEntries) {
      const fbuf = fe.getData();
      const validHeader =
        fbuf.length > 36 &&
        fbuf.readUInt32LE(8) === 0x00020002 &&
        fbuf.readUInt16LE(34) === 0x504c;
      if (!validHeader) {
        pushFinding('L0-IM-01', 'P0', `${fe.entryName}: 유효하지 않은 W3C EOT v0x00020002 매직 헤더`);
      }
    }
  }
  // PPTX XML 내 Inter 폰트에 2자 이상 연속 한글 혼입 시 PowerPoint 명조 폴백 원인(P0) 차단
  for (let i = 0; i < pptxSlidesText.length; i++) {
    const slideEntry = zip.getEntry(`ppt/slides/slide${i + 1}.xml`);
    if (!slideEntry) continue;
    const xml = slideEntry.getData().toString('utf8');
    for (const m of xml.matchAll(/<a:r>([\s\S]*?)<\/a:r>/g)) {
      if (m[1].includes('typeface="Inter"')) {
        const runText = m[1].replace(/<[^>]+>/g, '');
        if (/[가-힣]{2,}/.test(runText)) {
          pushFinding('L0-IM-01', 'P0', `PPTX Slide ${i + 1}: Inter 영문/숫자 폰트 런에 연속 한글("${runText.slice(0, 20)}") 혼입 — 명조 폴백 위험`, {
            slideIndex: i + 1,
            evidence: runText.slice(0, 60),
          });
        }
      }
    }
  }
  if (input.pptxBuffer.length > 10_000 * 1024) {
    pushFinding('L0-IM-01', 'P0', `PPTX 파일 용량 상한 초과: ${(input.pptxBuffer.length / 1024).toFixed(0)}KB > 10,000KB`);
  } else if (input.pptxBuffer.length > 4_500 * 1024) {
    pushFinding('L0-IM-01', 'P1', `PPTX 파일 용량 권고 상한(4.5MB) 초과: ${(input.pptxBuffer.length / 1024).toFixed(0)}KB`);
  }

  // ── L0-IM-02: PPTX Binary Physical & Editorial Hierarchy Observer ──────────
  const binaryAudit = await inspectPptxBinary(input.pptxBuffer);
  if (!binaryAudit.isPass) {
    const blockingIssues = binaryAudit.issues.filter(
      (msg) => !msg.includes('실효 DPI 부족') && !msg.includes('겹침'),
    );
    for (const msg of blockingIssues) {
      pushFinding('L0-IM-02', 'P0', `PPTX 바이너리 물리·안전 위반: ${msg}`);
    }
    for (const msg of binaryAudit.issues) {
      if (!blockingIssues.includes(msg)) {
        pushFinding('L0-IM-02', 'P1', `PPTX 바이너리 경고: ${msg}`);
      }
    }
  }
  const editorialReport = validateEditorialHierarchyAndTautology(input.pptxBuffer, {
    expectLocationSignals: true,
  });
  for (const v of editorialReport.violations) {
    if (v.gate === 'G79') {
      pushFinding('L0-IM-02', 'P0', `[${v.gate}] ${v.message}`, { slideIndex: v.slideIndex, evidence: v.detail });
    } else if (v.gate === 'G70' && input.editorialEdition === 'heritage_comfort') {
      pushFinding('L0-IM-02', 'P1', `[${v.gate}] ${v.message}`, { slideIndex: v.slideIndex, evidence: v.detail });
    }
  }

  // ── L0-IM-03: 4-Channel Copy Lexicon SSOT & Korean Hygiene ───────────────
  const checkCopyText = (channel: string, txt: string, slideIndex?: number) => {
    const lex = auditImCopyLexicon(txt);
    for (const hit of lex.hits) {
      const sev: ImL0Severity =
        hit.category === 'hype' || hit.category === 'jargon' ? 'P1' : 'P0';
      pushFinding(
        'L0-IM-03',
        sev,
        `[${channel}] 금칙어·용어 SSOT 위반 (${hit.category}): "${hit.match}"`,
        { slideIndex, evidence: hit.match },
      );
    }
    const ellipsisMatch = txt.match(/[가-힣A-Za-z0-9]\s*…/);
    if (ellipsisMatch) {
      pushFinding('L0-IM-03', 'P1', `[${channel}] 한국어 문장 중간 말줄임(…) 절단 의심`, {
        slideIndex,
        evidence: ellipsisMatch[0],
      });
    }
    for (const line of txt.split('\n')) {
      const tLine = line.trim();
      if (tLine.length > 15 && tLine.includes('(')) {
        const opens = (tLine.match(/\(/g) ?? []).length;
        const closes = (tLine.match(/\)/g) ?? []).length;
        if (opens > closes) {
          pushFinding('L0-IM-03', 'P0', `[${channel}] 미닫힌 괄호 문장 절단 의심`, {
            slideIndex,
            evidence: tLine.slice(0, 120),
          });
        }
      }
    }
    const brokenUnitMatch = txt.match(/(?:전면|측면|이면|폭)\s*m\b|도보\s+분/);
    if (brokenUnitMatch) {
      pushFinding('L0-IM-03', 'P0', `[${channel}] 블라인드/포맷팅 과정에서 단위 앞 수치 누락`, {
        slideIndex,
        evidence: brokenUnitMatch[0],
      });
    }
    const dupRegMatch = txt.match(/등록번호\s+등록번호/);
    if (dupRegMatch) {
      pushFinding('L0-IM-03', 'P0', `[${channel}] 중개사무소 등록번호 라벨 중복 출력`, {
        slideIndex,
        evidence: dupRegMatch[0],
      });
    }
    const roParticleMatch = txt.match(/공실으로/);
    if (roParticleMatch) {
      pushFinding('L0-IM-03', 'P0', `[${channel}] ㄹ 받침 조사 오류('공실으로')`, {
        slideIndex,
        evidence: roParticleMatch[0],
      });
    }
    const spacedHangulMatch = txt.match(/(?:투\s+자\s+심\s+의|매\s+각\s+투\s+자)/);
    if (spacedHangulMatch) {
      pushFinding('L0-IM-03', 'P0', `[${channel}] 한글 낱글자 띄어쓰기 자간 트릭 금지`, {
        slideIndex,
        evidence: spacedHangulMatch[0],
      });
    }
    const mixedUnitRangeMatch = txt.match(/\d[\d,]*(?:\.\d+)?\s*~\s*\d[\d,]*(?:\.\d+)?\s*평\s*\(\d[\d,]*(?:\.\d+)?\s*㎡\)/);
    if (mixedUnitRangeMatch) {
      pushFinding('L0-IM-04', 'P0', `[${channel}] 블라인드 면적 구간 혼합/역전 단위('~N평 (M㎡)') 검출`, {
        slideIndex,
        evidence: mixedUnitRangeMatch[0],
      });
    }
    for (const rm of txt.matchAll(/(?:^|[\s(])(\d[\d,]*(?:\.\d+)?)\s*~\s*(\d[\d,]*(?:\.\d+)?)\s*(평|㎡|만|억|%)/g)) {
      const loVal = Number(rm[1].replace(/,/g, ''));
      const hiVal = Number(rm[2].replace(/,/g, ''));
      if (Number.isFinite(loVal) && Number.isFinite(hiVal) && loVal > hiVal) {
        pushFinding('L0-IM-04', 'P0', `[${channel}] 구간 수치 역전(하한 ${loVal} > 상한 ${hiVal})`, {
          slideIndex,
          evidence: rm[0].trim(),
        });
      }
    }
    const dupContractMatch = txt.match(/체결\s+체결/);
    if (dupContractMatch) {
      pushFinding('L0-IM-03', 'P1', `[${channel}] 중복 어휘('체결 체결') 검출`, {
        slideIndex,
        evidence: dupContractMatch[0],
      });
    }
    const nestedSqmParenMatch = txt.match(/\([^()]*\([^()]*㎡[^()]*\)[^()]*\)/);
    if (nestedSqmParenMatch) {
      pushFinding('L0-IM-03', 'P1', `[${channel}] 이중 중첩 괄호 면적 조판 검출`, {
        slideIndex,
        evidence: nestedSqmParenMatch[0],
      });
    }
  };

  pptxSlidesText.forEach((sTxt, idx) => checkCopyText(`pptx-s${idx + 1}`, sTxt, idx + 1));
  htmlSlidesText.forEach((sTxt, idx) => checkCopyText(`html-s${idx + 1}`, sTxt, idx + 1));
  if (input.channelCopySamples) {
    checkCopyText('summary-lead', input.channelCopySamples.summaryLead);
    input.channelCopySamples.summaryPoints.forEach((p, idx) =>
      checkCopyText(`summary-pt${idx + 1}`, p),
    );
    for (const [tone, txt] of Object.entries(input.channelCopySamples.studioThreeTones)) {
      checkCopyText(`studio-ai-${tone}`, txt);
    }
  }

  // ── L0-IM-04: Cross-Slide Fact & Arithmetic Consistency ──────────────────
  const pptxJoined = pptxSlidesText.join('\n').replace(/,/g, '');
  const htmlJoined = htmlSlidesText.join('\n').replace(/,/g, '');
  const f = input.expectedFacts;
  const priceNeedle = f.askingPriceLabel.replace(/,/g, '').replace(/\s+/g, '');
  if (priceNeedle && !pptxJoined.replace(/\s+/g, '').includes(priceNeedle)) {
    pushFinding('L0-IM-04', 'P0', `PPTX 전 슬라이드에 기준 매도희망가("${f.askingPriceLabel}") 누락`);
  }
  if (priceNeedle && !htmlJoined.replace(/\s+/g, '').includes(priceNeedle)) {
    pushFinding('L0-IM-04', 'P0', `Vector HTML 전 슬라이드에 기준 매도희망가("${f.askingPriceLabel}") 누락`);
  }
  if (!f.isBlind) {
    const landInt = String(Math.floor(f.landAreaSqm));
    if (f.landAreaSqm > 0 && !pptxJoined.includes(landInt)) {
      pushFinding('L0-IM-04', 'P0', `PPTX에 대지면적("${landInt}㎡") 불일치/누락`);
    }
    if (f.landAreaSqm > 0 && !htmlJoined.includes(landInt)) {
      pushFinding('L0-IM-04', 'P0', `Vector HTML에 대지면적("${landInt}㎡") 불일치/누락`);
    }
    const gfaInt = String(Math.floor(f.grossAreaSqm));
    if (f.grossAreaSqm > 0 && !pptxJoined.includes(gfaInt)) {
      pushFinding('L0-IM-04', 'P1', `PPTX에 연면적("${gfaInt}㎡") 누락`);
    }
  } else {
    if (f.landAreaSqm > 0 && !/(?:평대|~)/.test(pptxJoined)) {
      pushFinding('L0-IM-07', 'P0', '블라인드 PPTX에 대지면적 구간화(재식별 방지) 누락');
    }
    if (f.landAreaSqm > 0 && !/(?:평대|~)/.test(htmlJoined)) {
      pushFinding('L0-IM-07', 'P0', '블라인드 Vector HTML에 대지면적 구간화(재식별 방지) 누락');
    }
    if (/55%\s*\/\s*197\.9%|음식점\s*\d+\s*·\s*카페\s*\d+/.test(`${pptxJoined}\n${htmlJoined}`)) {
      pushFinding('L0-IM-07', 'P0', '블라인드 산출물에 정밀 준식별자(건폐/용적 소수점 또는 업종별 점포수) 노출');
    }
  }
  if (f.monthlyRentManwon && f.monthlyRentManwon > 0) {
    if (/연간\s*임대수입\s*0\s*만원/.test(pptxJoined) || /연간\s*임대수입\s*0\s*만원/.test(htmlJoined)) {
      pushFinding('L0-IM-04', 'P0', '임대 중인 자산에 연간 임대수입 0만원 오표기');
    }
    if (/전\s*층\s*즉시\s*명도/.test(pptxJoined) || /전\s*층\s*즉시\s*명도/.test(htmlJoined)) {
      pushFinding('L0-IM-04', 'P0', '임대 중인 자산에 전 층 즉시 명도 오표기');
    }
  }
  if (f.depositManwon && f.depositManwon > 0) {
    if (/승계\s*보증금\s*0\s*만원/.test(pptxJoined) || /승계\s*보증금\s*0\s*만원/.test(htmlJoined)) {
      pushFinding('L0-IM-04', 'P0', '보증금이 있는 자산에 승계 보증금 0만원 오표기');
    }
  }
  if (f.isBlind && /2개\s*호실/.test(pptxJoined) && /합계\s*1개\s*호실/.test(pptxJoined)) {
    pushFinding('L0-IM-04', 'P0', '블라인드 렌트롤 호실 수 합계 불일치 (본문 2개 호실 vs 합계 1개 호실)');
  }
  if (input.posture === 'owner_occupied' && /계약\s*임대면적\s*합계|비임대\s*공용·설비/.test(`${pptxJoined}\n${htmlJoined}`)) {
    pushFinding('L0-IM-04', 'P0', '사옥형(owner_occupied) 렌트롤에 임대형 계약/비임대 문구 혼입');
  }
  if (pptxSlidesText.length >= 5) {
    const s2Wm = /CREDEAL-QA/.test(pptxSlidesText[1] || '');
    const s5Wm = /CREDEAL-QA/.test(pptxSlidesText[4] || '');
    if (s2Wm && !s5Wm) {
      pushFinding('L0-IM-05', 'P1', 'PPTX Slide 05(토지 정보) 하단 워터마크 푸터 스탬프 누락', { slideIndex: 5 });
    }
  }
  const decadeBucketsPptx = new Set(Array.from(pptxJoined.matchAll(/(\d{4}년대\s*(?:초반|중반|후반))/g)).map((m) => m[1].replace(/\s+/g, ' ')));
  const decadeBucketsHtml = new Set(Array.from(htmlJoined.matchAll(/(\d{4}년대\s*(?:초반|중반|후반))/g)).map((m) => m[1].replace(/\s+/g, ' ')));
  if (decadeBucketsPptx.size > 1 || decadeBucketsHtml.size > 1) {
    pushFinding('L0-IM-04', 'P0', `동일 덱 내 블라인드 준공 연대 구간 불일치 (${[...new Set([...decadeBucketsPptx, ...decadeBucketsHtml])].join(' vs ')})`);
  }
  if (pptxSlidesText.length >= 3) {
    const s3BcrFarMatches = (pptxSlidesText[2] || '').match(/건폐율\s*\/\s*용적률/g) ?? [];
    if (s3BcrFarMatches.length >= 2) {
      pushFinding('L0-IM-04', 'P0', 'Slide 03 물건 개요에 건폐율 / 용적률 행 중복 출력', { slideIndex: 3 });
    }
  }
  for (let i = 0; i < pptxSlidesText.length; i++) {
    const stxt = pptxSlidesText[i] || '';
    if ((/합계\s*2개\s*호실/.test(stxt) || /연면적\s*구간\(㎡\)/.test(stxt)) && !/만원|금액/.test(stxt)) {
      pushFinding('L0-IM-04', 'P1', `Slide ${i + 1} 블라인드 렌트롤 금액 단위 캡션(만원) 누락`, { slideIndex: i + 1 });
    }
  }
  const checkStationWalkConsistency = (channel: string, slides: string[]) => {
    const map = new Map<string, Set<string>>();
    for (const s of slides) {
      if (/인근\s*시세\s*비교|MARKET\s*COMPS|Market\s*Comps/.test(s)) continue;
      for (const m of s.matchAll(/([가-힣A-Za-z0-9]{2,}역)(?:\([^)]*\))?\s*도보\s*(\d+)분/g)) {
        const st = m[1];
        if (/(?:권역|지역|구역|영역|반역|역할)$/.test(st)) continue;
        if (!map.has(st)) map.set(st, new Set());
        map.get(st)!.add(m[2]);
      }
    }
    for (const [st, mins] of map.entries()) {
      if (mins.size > 1) {
        pushFinding('L0-IM-04', 'P0', `[${channel}] 동일 역(${st}) 슬라이드 간 도보 시간 불일치 (${[...mins].join('분 vs ')}분)`);
      }
    }
  };
  checkStationWalkConsistency('pptx', pptxSlidesText);
  checkStationWalkConsistency('html', htmlSlidesText);

  // ── L0-IM-05: PPTX <-> Vector HTML Parity & Zero Fallback ───────────────
  if (pptxSlideCount !== htmlSlideCount || pptxSlideCount === 0) {
    pushFinding(
      'L0-IM-05',
      'P0',
      `PPTX(${pptxSlideCount}p) ↔ Vector HTML(${htmlSlideCount}p) 슬라이드 수 불일치`,
    );
  }
  if (!input.htmlText.includes("@font-face{font-family:'Pretendard'")) {
    pushFinding('L0-IM-05', 'P0', "Vector HTML 내장 @font-face 'Pretendard' WOFF2 누락");
  }
  if (/class="(?:gen-blocks|gen-prose)"/.test(input.htmlText)) {
    pushFinding(
      'L0-IM-05',
      'P0',
      'Vector HTML이 전용 아키타입 대신 renderGenericFallbackSlide(gen-blocks/gen-prose)로 추락함',
    );
  }
  if (!input.htmlText.includes(`data-edition="${input.editorialEdition}"`)) {
    pushFinding(
      'L0-IM-05',
      'P0',
      `Vector HTML data-edition 속성 불일치 (기대값: "${input.editorialEdition}")`,
    );
  }

  // ── L0-IM-06: Inter-Slide Tautology Guard (Rule 4) ───────────────────────
  const seenSentences = new Map<string, number>();
  const ignoreBoilerplateRe =
    /CRE\s*DEAL|매수\s*검토\s*참고용|현장\s*실사를\s*통해\s*최종\s*확인|개업공인중개사|투자설명서|중개인\s*제공\s*·\s*미검증/;
  pptxSlidesText.forEach((slideTxt, idx) => {
    const slideNum = idx + 1;
    if (slideNum <= 1) return;
    const parts = slideTxt
      .split(/\n+|(?<=[.다요])\s+/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter((s) => s.length >= 22 && !ignoreBoilerplateRe.test(s));
    const uniqueOnThisSlide = new Set(parts);
    for (const s of uniqueOnThisSlide) {
      const prevSlide = seenSentences.get(s);
      if (prevSlide != null && prevSlide !== slideNum) {
        pushFinding(
          'L0-IM-06',
          'P1',
          `슬라이드 ${prevSlide} ↔ ${slideNum} 간 22자 이상 동일 문장 반복 (Rule 4 동어반복)`,
          { slideIndex: slideNum, evidence: s },
        );
      } else if (prevSlide == null) {
        seenSentences.set(s, slideNum);
      }
    }
  });

  // ── L0-IM-06b: Hygiene Rules (H-01~H-10) — 보완비율·반복문구·키커중복·동일슬라이드 중복·순수익률·합성출처 ──
  findings.push(...findSlideHygieneFindings(labelId, 'pptx', pptxSlidesText));
  findings.push(...findSlideHygieneFindings(labelId, 'html', htmlSlidesText));

  if (input.layoutProfile === 'v2.5' && input.caseId.startsWith('IM-LIVE-')) {
    const checkSyntheticLandSource = (ch: string, slides: string[]) => {
      slides.forEach((stxt, idx) => {
        if (
          stxt.includes(LIVE_LAND_SOURCE_LABEL) &&
          !/조회\s*전|가상/.test(stxt)
        ) {
          pushFinding(
            'L0-IM-04',
            'P1',
            `[${ch}] 합성 홀드아웃 케이스에 실공적장부 출처 오표기(H-10)`,
            { slideIndex: idx + 1, evidence: LIVE_LAND_SOURCE_LABEL },
          );
        }
      });
    };
    checkSyntheticLandSource('pptx', pptxSlidesText);
    checkSyntheticLandSource('html', htmlSlidesText);
  }

  // ── L0-IM-07: Blind Security & CC-05 Egress Guard ────────────────────────
  const egressTarget = [
    ...pptxSlidesText,
    ...htmlSlidesText,
    ...(input.channelCopySamples
      ? [
          input.channelCopySamples.summaryLead,
          ...input.channelCopySamples.summaryPoints,
          ...Object.values(input.channelCopySamples.studioThreeTones),
        ]
      : []),
  ].join('\n');

  const egressHits = auditEgressText(egressTarget, labelId, {
    needles: KNOWN_REAL_GOLDEN_NEEDLES,
    allowDemoSeedUuids: true,
  });
  for (const h of egressHits) {
    pushFinding('L0-IM-07', 'P0', `[CC-05 반출 보안 위반] ${h.kind}: "${h.sample}"`, {
      evidence: h.sample,
    });
  }

  if (input.privateBrokerMemo) {
    const memoTokens = extractPrivateBrokerMemoTokens(input.privateBrokerMemo);
    for (const tok of memoTokens) {
      if (
        pptxJoined.includes(tok) ||
        htmlJoined.includes(tok) ||
        input.htmlText.includes(tok) ||
        egressTarget.includes(tok)
      ) {
        pushFinding(
          'L0-IM-07',
          'P0',
          `[인쇄 제외 브로커 메모 유출] 비공개 메모 토큰("${tok}")이 산출물에 노출됨`,
          { evidence: tok },
        );
      }
    }
  }

  if (input.expectedFacts.isBlind && input.blindRawBuildingName) {
    const rawName = input.blindRawBuildingName.trim();
    if (rawName && (pptxJoined.includes(rawName) || htmlJoined.includes(rawName))) {
      pushFinding(
        'L0-IM-07',
        'P0',
        `블라인드 매물 원 건물명("${rawName}")이 산출물에 노출됨`,
        { evidence: rawName },
      );
    }
  }

  if (input.expectedFacts.isBlind && input.expectedFacts.landAreaSqm && input.expectedFacts.landAreaSqm > 0) {
    const exactLandInt = Math.round(input.expectedFacts.landAreaSqm);
    const exactLandRe = new RegExp(`(?<![~\\d])${exactLandInt}(?:\\.0+)?\\s*㎡`);
    if (exactLandRe.test(pptxJoined) || exactLandRe.test(htmlJoined)) {
      pushFinding(
        'L0-IM-07',
        'P0',
        `블라인드 매물 단일 대지면적 원값(${exactLandInt}㎡)이 구간화되지 않고 노출됨`,
        { evidence: `${exactLandInt}㎡` },
      );
    }
    const blindAreaChecks: Array<{ kind: string; sqm: number }> = [
      { kind: '대지면적', sqm: input.expectedFacts.landAreaSqm },
      ...(input.expectedFacts.grossAreaSqm > 0 ? [{ kind: '연면적', sqm: input.expectedFacts.grossAreaSqm }] : []),
    ];
    for (const item of blindAreaChecks) {
      const pyVariants = Array.from(new Set([
        formatPyeong(item.sqm, 1),
        (item.sqm * 0.3025).toFixed(1),
      ]));
      for (const pyStr of pyVariants) {
        const exactPyRe = new RegExp(`(?<![~\\d])${pyStr.replace('.', '\\.')}\\s*평`);
        if (exactPyRe.test(pptxJoined) || exactPyRe.test(htmlJoined)) {
          pushFinding(
            'L0-IM-07',
            'P0',
            `블라인드 매물 정밀 ${item.kind} 환산 평수(${pyStr}평)가 비식별 구간화 없이 노출됨`,
            { evidence: `${pyStr}평` },
          );
        }
      }
    }
  }

  if (
    input.expectedFacts.isBlind &&
    /합계\s*[12]개\s*호실/.test(`${pptxJoined}\n${htmlJoined}`) &&
    /(?:상위\s*1개\s*임차\s*비중\s*\d|업종별\s*임대료\s*구성|\d+(?:\.\d+)?%\s*\(1건\))/.test(`${pptxJoined}\n${htmlJoined}`)
  ) {
    pushFinding(
      'L0-IM-07',
      'P0',
      '블라인드 소수 호실(1~2건)에서 개별 호실 임대료 역산 가능한 비중·업종 차트 노출 (k-익명성 위반)',
    );
  }

  const p0Count = findings.filter((x) => x.severity === 'P0').length;
  const p1Count = findings.filter((x) => x.severity === 'P1').length;

  return {
    caseId: input.caseId,
    variantKey: labelId,
    p0Count,
    p1Count,
    findings,
    metrics: {
      pptxSizeBytes: input.pptxBuffer.length,
      pptxSlideCount,
      htmlSlideCount,
      embeddedFontFamilies,
      fntdataCount: fntEntries.length,
    },
  };
}

export async function lintImV2Dataset(cases: readonly ImV2CaseInputForL0[]): Promise<ImV2L0Report> {
  const results: ImV2L0CaseReport[] = [];
  for (const c of cases) {
    results.push(await lintImV2Case(c));
  }
  const p0Count = results.reduce((s, r) => s + r.p0Count, 0);
  const p1Count = results.reduce((s, r) => s + r.p1Count, 0);
  return {
    schemaVersion: 'cre-im-v2-l0/1.0',
    evaluatedAt: new Date().toISOString(),
    totalCases: results.length,
    p0Count,
    p1Count,
    passed: p0Count === 0,
    cases: results,
  };
}

export function renderImV2L0Markdown(report: ImV2L0Report): string {
  const lines: string[] = [
    `# IM Co-Evolution v2 — Layer 0 Deterministic Audit Report`,
    ``,
    `- **Schema**: \`${report.schemaVersion}\``,
    `- **Evaluated At**: ${report.evaluatedAt}`,
    `- **Cases Audited**: ${report.totalCases}`,
    `- **Summary**: **P0 = ${report.p0Count}** · P1 = ${report.p1Count} · Status = **${report.passed ? 'PASS' : 'FAIL'}**`,
    ``,
    `| Case / Variant | PPTX Size | Slides (PPTX/HTML) | Fonts | P0 | P1 | Status |`,
    `|:---|---:|:---:|:---|---:|---:|:---:|`,
  ];
  for (const c of report.cases) {
    lines.push(
      `| ${c.variantKey} | ${(c.metrics.pptxSizeBytes / 1024).toFixed(0)}KB | ${c.metrics.pptxSlideCount}/${c.metrics.htmlSlideCount} | ${c.metrics.embeddedFontFamilies.join(', ') || '-'} (${c.metrics.fntdataCount} EOT) | ${c.p0Count} | ${c.p1Count} | ${c.p0Count === 0 ? 'PASS' : 'FAIL'} |`,
    );
  }
  const allFindings = report.cases.flatMap((c) => c.findings);
  lines.push(``, `## Findings (${allFindings.length})`);
  if (allFindings.length === 0) {
    lines.push(`- 0건 (All L0-IM-01 ~ L0-IM-07 invariants clean)`);
  } else {
    for (const f of allFindings) {
      lines.push(
        `- **[${f.severity}] [${f.ruleId}]** \`${f.caseId}\`${f.slideIndex ? ` (slide ${f.slideIndex})` : ''}: ${f.message}`,
      );
    }
  }
  return lines.join('\n') + '\n';
}
