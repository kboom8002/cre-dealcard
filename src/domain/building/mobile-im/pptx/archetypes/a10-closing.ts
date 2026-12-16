import type PptxGenJS from 'pptxgenjs';
import * as L from '../imlib';
import { C, M, CW, KR, NUM, CD, THEME_META } from '../imlib';
import type { ProvenanceKind } from '../imlib';
import { optimizeImageForPptx } from '../utils/image-optimizer';

export interface ArchetypeInput {
  pres: PptxGenJS;
  slideNum: number;
  docno: string;
  watermarkText?: string;
  data: Record<string, any>;
  grade: 'A' | 'B' | 'C';
  provenance: Record<string, ProvenanceKind>;
}

export interface ArchetypeOutput {
  slide: ReturnType<PptxGenJS['addSlide']>;
  warnings: string[];
}

/**
 * A10 — 마감 · 표기 기준 · 다음 단계 (통합 dark 슬라이드)
 * A09 Process + A10 Closing 통합 — 깔끔한 단일 마감 슬라이드
 */
export async function buildA10Closing(input: ArchetypeInput): Promise<ArchetypeOutput> {
  const editionId = L.getEditionId();
  const edSpec = L.getEditionSpec();
  const isComfort = editionId === 'heritage_comfort';
  const isSwiss = editionId === 'swiss_minimal_modern';
  const useLightClosing = isComfort || isSwiss;
  const mx = L.getMarginX();
  const cw = L.getContentW();

  const slide = useLightClosing ? L.light(input.pres) : L.dark(input.pres);
  const warnings: string[] = [];
  if (useLightClosing) {
    L.head(slide, input.slideNum, input.data.kicker || 'DISCLAIMER', input.data.title || '표기 기준 및 면책');
  } else {
    L.headD(slide, input.slideNum, input.data.kicker || 'DISCLAIMER', input.data.title || '표기 기준 및 면책');
  }
  const isBasicClosing =
    THEME_META.presetId === 'credeal_basic' ||
    input.data?.isBasicIm === true ||
    input.data?.preset === 'credeal_basic' ||
    input.data?.title === '문의 및 유의사항';

  const cardBg = useLightClosing ? edSpec.surfaceHex : CD.block;
  const cardBorder = useLightClosing ? C.line : CD.border;
  const primaryFg = useLightClosing ? C.ink : 'FFFFFF';
  const bodyFg = useLightClosing ? C.body : CD.body;
  const muteFg = useLightClosing ? C.mute : CD.mute;
  const accentFg = useLightClosing
    ? C.brass
    : editionId === 'editorial_monograph'
      ? 'F4A261'
      : editionId === 'deal_sheet_compact'
        ? 'FBBF24'
        : C.brass;
  const circleFill = useLightClosing ? C.brass : accentFg;
  const circleTextFg = useLightClosing
    ? 'FFFFFF'
    : editionId === 'institutional_standard'
      ? 'FFFFFF'
      : '0B1120';

  // ── 상단: 다음 단계 (프로세스 3단계 가로 바) ──
  const closingPosture = String((input.data as any)?.posture || '').toLowerCase();
  const isBlindClosing = Boolean((input.data as any)?.isBlind);
  const isAllVacantClosing = Boolean((input.data as any)?.isAllVacant);
  const step1Desc = isBlindClosing
    ? '담당 중개사에게 자료번호를 알려 관심을 표명하고 NDA 체결을 신청합니다'
    : '담당 중개사에게 초기 관심 표명 및 상담 요청';
  const step2Desc = isBlindClosing
    ? '비밀유지계약 체결 후 소재지·임차인·공부 등 식별 정보와 세부 자료를 제공합니다'
    : closingPosture === 'development'
      ? '비밀유지계약 체결 후 필지별 공부·토지이용계획확인서·신축 검토안·명도 현황 자료를 제공합니다'
      : closingPosture === 'owner_occupied'
        ? '비밀유지계약 체결 후 층별 도면·설비 유지관리 이력·점유 인도 일정 자료를 제공합니다'
        : closingPosture === 'operating'
          ? '비밀유지계약 체결 후 위탁운영계약서·최근 12개월 객실 실적·매출·비용 명세를 제공합니다'
          : isAllVacantClosing
            ? '비밀유지계약 체결 후 층별 도면·설비 점검 이력·인근 임대 시세 자료를 제공합니다'
            : '비밀유지계약 체결 후 상세 임대차 계약서·재무 자료를 제공합니다';
  const step3Desc = isBlindClosing
    ? '실사 후 의향서(LOI) 접수 시 세부 계약서와 권리관계 원본을 열람합니다'
    : closingPosture === 'development'
      ? '필지 경계·접도·명도 현황과 인허가 여건 확인 후 의향서(LOI)를 제출합니다'
      : closingPosture === 'owner_occupied'
        ? '건물 상태·설비 사양과 인도 조건을 직접 확인한 뒤 의향서(LOI)를 제출합니다'
        : '건물 상태와 주요 설비를 직접 확인한 뒤 의향서(LOI)를 제출합니다';
  const processSteps = [
    { num: '01', title: '관심 표명', desc: step1Desc },
    { num: '02', title: 'NDA 체결', desc: step2Desc },
    { num: '03', title: '현장 실사', desc: step3Desc },
  ];

  const stepGap = 0.16;
  const stepW = (cw - stepGap * 2) / 3;
  const stepY = 1.60;
  const stepH = isComfort ? 0.78 : 0.72;

  processSteps.forEach((s, i) => {
    const x = mx + i * (stepW + stepGap);

    // 배경
    if (isSwiss) {
      slide.addShape('line', {
        x, y: stepY, w: stepW, h: 0,
        line: { color: C.ink, width: 1.0 },
      });
    } else {
      slide.addShape(isComfort ? 'rect' : 'roundRect', {
        x, y: stepY, w: stepW, h: stepH,
        ...(isComfort ? {} : { rectRadius: 0.04 }),
        fill: { color: cardBg },
        ...(useLightClosing ? { line: { color: cardBorder, width: 0.75 } } : {}),
      });
    }

    // 번호 원
    slide.addShape('ellipse', {
      x: x + 0.12, y: stepY + (stepH - 0.48) / 2, w: 0.48, h: 0.48,
      fill: { color: circleFill },
    });
    slide.addText(s.num, {
      x: x + 0.12, y: stepY + (stepH - 0.48) / 2, w: 0.48, h: 0.48,
      align: 'center', valign: 'middle',
      fontFace: NUM, fontSize: 14, bold: true, color: circleTextFg, margin: 0,
    });

    // 타이틀 + 설명 (번호 옆에 인라인)
    slide.addText(s.title, {
      x: x + 0.72, y: stepY + 0.10, w: stepW - 0.84, h: 0.26,
      fontFace: KR, fontSize: isComfort ? 11.5 : 11, bold: true, color: primaryFg, margin: 0,
    });
    slide.addText(s.desc, {
      x: x + 0.72, y: stepY + 0.37, w: stepW - 0.84, h: 0.32,
      fontFace: KR, fontSize: isComfort ? 9.8 : 9, color: muteFg, margin: 0, valign: 'top', shrinkText: true,
    });

    // 화살표 (마지막 제외)
    if (i < 2) {
      slide.addText('→', {
        x: x + stepW, y: stepY + 0.15, w: stepGap, h: 0.42,
        align: 'center', valign: 'middle',
        fontFace: KR, fontSize: 16, color: accentFg, margin: 0,
      });
    }
  });

  // ── 중앙: 한 줄 매수 제안(closingLine) + 담당 중개사 와이드 카드 ──
  const sectionY = stepY + stepH + (isBasicClosing ? 0.38 : 0.22);

  const closingLine = String(
    (input.data as any)?.closingLine ?? (input.data?.brokerContact as any)?.closingLine ?? ''
  ).trim();

  let brokerSectionY = sectionY;
  if (closingLine) {
    const quoteH = isBasicClosing ? 0.58 : 0.46;
    slide.addShape(isComfort || isSwiss ? 'rect' : 'roundRect', {
      x: mx, y: sectionY, w: cw, h: quoteH,
      ...(isComfort || isSwiss ? {} : { rectRadius: 0.05 }),
      fill: { color: cardBg },
      ...(useLightClosing ? { line: { color: cardBorder, width: 0.7 } } : {}),
    });
    slide.addShape('rect', {
      x: mx, y: sectionY, w: 0.06, h: quoteH,
      fill: { color: accentFg },
    });
    slide.addText(closingLine, {
      x: mx + 0.22, y: sectionY + 0.06, w: cw - 0.40, h: quoteH - 0.12,
      fontFace: KR, fontSize: isComfort ? 11.5 : 10.5, bold: true, color: primaryFg,
      margin: 0, valign: 'middle', shrinkText: true,
    });
    brokerSectionY = sectionY + quoteH + 0.18;
  }

  // 중개사 문의처 와이드 카드
  const rawBroker = input.data.brokerContact || {};
  const DUMMY_BROKER_VALUES = new Set([
    '담당 공인중개사',
    '전담 부동산중개법인',
    '크리딜 파트너 중개법인',
    '11560-2023-00412',
    '02-558-7700',
    '-',
  ]);
  const cleanBrokerVal = (v: unknown) => {
    const s = String(v || '').trim();
    return !s || DUMMY_BROKER_VALUES.has(s) ? '' : s;
  };
  const cleanRepName = cleanBrokerVal(
    (rawBroker as Record<string, unknown>).representativeName ||
      (rawBroker as Record<string, unknown>).representative_name ||
      (input.data as Record<string, unknown>).representativeName ||
      (input.data as Record<string, unknown>).representative_name
  )
    .replace(/^대표\s*(?:자)?\s*[:：]?\s*/, '')
    .trim();
  const cleanStaffName = cleanBrokerVal(rawBroker.name)
    .replace(/^담당\s+담당/, '담당')
    .replace(/^담당\s*(?:자)?\s*[:：]?\s*/, '')
    .trim();
  const broker = {
    name: cleanStaffName,
    representativeName: cleanRepName,
    title: cleanBrokerVal(rawBroker.title),
    phone: cleanBrokerVal(rawBroker.phone),
    email: cleanBrokerVal(rawBroker.email),
    company: cleanBrokerVal(rawBroker.company),
    registrationNo: cleanBrokerVal(rawBroker.registrationNo),
    officeAddress: cleanBrokerVal(
      (rawBroker as Record<string, unknown>).officeAddress ||
        (rawBroker as Record<string, unknown>).office_address ||
        (rawBroker as Record<string, unknown>).address
    ),
  };
  const hasBrokerInfo = Boolean(
    broker.name ||
      broker.representativeName ||
      broker.phone ||
      broker.company ||
      broker.officeAddress ||
      broker.registrationNo
  );

  let logoImg: Awaited<ReturnType<typeof optimizeImageForPptx>> | null = null;
  if (input.data?.logoUrl) {
    try {
      logoImg = await optimizeImageForPptx(input.data.logoUrl as string, 200, 90);
    } catch {
      warnings.push('로고 이미지 로딩 실패 (closing)');
    }
  }

  let afterBrokerY = brokerSectionY;
  if (hasBrokerInfo || isBlindClosing) {
    if (!hasBrokerInfo && isBlindClosing) {
      L.sub(slide, mx, brokerSectionY, cw, '비공개 매각 · 전담 자문 창구 안내', !useLightClosing);
      const contactY = brokerSectionY + 0.34;
      const contactH = isBasicClosing ? 1.80 : 1.50;
      slide.addShape(isComfort || isSwiss ? 'rect' : 'roundRect', {
        x: mx, y: contactY, w: cw, h: contactH,
        ...(isComfort || isSwiss ? {} : { rectRadius: 0.06 }),
        fill: { color: cardBg },
        line: { color: isSwiss ? C.line : accentFg, width: 0.9 },
      });
      slide.addShape('rect', {
        x: mx + 0.18, y: contactY + 0.18, w: 0.06, h: contactH - 0.36,
        fill: { color: accentFg }, line: { color: accentFg, width: 0 },
      });
      slide.addText('NDA 체결 후 비식별 상세 요약 제공 · LOI 접수 후 공부·임대차 원본 열람', {
        x: mx + 0.40, y: contactY + 0.34, w: cw - 0.70, h: 0.40,
        fontFace: KR, fontSize: 14, bold: true, color: primaryFg, margin: 0,
      });
      slide.addText(
        `본 매물은 매도인 요청에 따라 블라인드 모드로 운영됩니다. 본 자료를 전달해 드린 전담 매각자문 담당자에게 자료번호(${input.docno})로 회신해 주시면 NDA 체결 후 상세 요약 및 자문 창구를 안내해 드립니다.${(rawBroker as Record<string, unknown>)?.ndaDeskGuide ? `\n${String((rawBroker as Record<string, unknown>).ndaDeskGuide)}` : ''}`,
        {
          x: mx + 0.40, y: contactY + 0.80, w: cw - 0.70, h: 0.82,
          fontFace: KR, fontSize: 10.8, color: bodyFg, valign: 'top', lineSpacingMultiple: 1.32, margin: 0,
        },
      );
      afterBrokerY = contactY + contactH + 0.18;
    } else if (hasBrokerInfo) {
    L.sub(slide, mx, brokerSectionY, cw, '담당 매각자문 · 중개사무소 법정 표시사항', !useLightClosing);
    const contactY = brokerSectionY + 0.34;
    const contactH = isBasicClosing ? (closingLine ? 1.92 : 2.18) : 1.55;

    // Outer Advisor Signature Card container
    slide.addShape(isComfort || isSwiss ? 'rect' : 'roundRect', {
      x: mx, y: contactY, w: cw, h: contactH,
      ...(isComfort || isSwiss ? {} : { rectRadius: 0.06 }),
      fill: { color: cardBg },
      line: { color: isSwiss ? C.line : accentFg, width: 0.9 },
    });

    // Left vertical brass signature seal bar
    slide.addShape('rect', {
      x: mx + 0.18,
      y: contactY + 0.18,
      w: 0.06,
      h: contactH - 0.36,
      fill: { color: accentFg },
      line: { color: accentFg, width: 0 },
    });

    const primaryAdvisorName =
      broker.name || broker.representativeName || broker.company || '담당 공인중개사';
    const roleBadgeText = broker.title
      ? broker.title
      : broker.registrationNo
        ? '개업공인중개사 · 매각자문'
        : '전담 자문';
    const contactLine = [
      broker.phone ? `☎ ${broker.phone}` : '',
      broker.email ? `✉ ${broker.email}` : '',
    ].filter(Boolean).join('   ');

    const statutoryPairs: Array<{ k: string; v: string }> = [
      ...(broker.company ? [{ k: '상호', v: broker.company }] : []),
      ...(broker.representativeName ? [{ k: '대표자', v: broker.representativeName }] : []),
      ...(broker.registrationNo
        ? [{ k: '등록번호', v: String(broker.registrationNo).replace(/^등록번호\s*[:：]?\s*/, '').trim() }]
        : []),
      ...(broker.officeAddress ? [{ k: '소재지', v: broker.officeAddress }] : []),
      ...(broker.phone && !contactLine ? [{ k: '연락처', v: broker.phone }] : []),
    ];

    const usableTotalW = logoImg ? cw - 2.15 : cw - 0.56;
    const hasRightLedger = statutoryPairs.length >= 2;
    const leftColX = mx + 0.36;
    const leftColW = hasRightLedger ? usableTotalW * 0.44 : usableTotalW;
    const rightColX = leftColX + leftColW + 0.30;
    const rightColW = hasRightLedger ? Math.max(2.8, usableTotalW - leftColW - 0.30) : 0;

    // Left Column: Advisor Seal & Direct Contact
    const leftPadTop = contactY + (isBasicClosing ? 0.28 : 0.20);
    slide.addText(roleBadgeText, {
      x: leftColX,
      y: leftPadTop,
      w: leftColW,
      h: 0.24,
      fontFace: KR,
      fontSize: isComfort ? 10.0 : 9.5,
      bold: true,
      color: accentFg,
      valign: 'middle',
      shrinkText: true,
      margin: 0,
    });

    slide.addText(primaryAdvisorName, {
      x: leftColX,
      y: leftPadTop + 0.26,
      w: leftColW,
      h: 0.42,
      fontFace: KR,
      fontSize: isComfort ? 16.5 : 15,
      bold: true,
      color: primaryFg,
      valign: 'middle',
      shrinkText: true,
      margin: 0,
    });

    if (contactLine) {
      slide.addText(contactLine, {
        x: leftColX,
        y: leftPadTop + 0.72,
        w: leftColW,
        h: 0.34,
        fontFace: KR,
        fontSize: isComfort ? 12.5 : 11,
        bold: true,
        color: bodyFg,
        valign: 'middle',
        shrinkText: true,
        margin: 0,
      });
    }

    if (!hasRightLedger && statutoryPairs.length === 1) {
      slide.addText(`${statutoryPairs[0].k}: ${statutoryPairs[0].v}`, {
        x: leftColX,
        y: leftPadTop + 1.08,
        w: leftColW,
        h: 0.28,
        fontFace: KR,
        fontSize: isComfort ? 10.5 : 10,
        color: muteFg,
        valign: 'middle',
        shrinkText: true,
        margin: 0,
      });
    }

    // Right Column: Vertical divider + Statutory 5-Item Ledger
    if (hasRightLedger && rightColW > 0) {
      slide.addShape('rect', {
        x: leftColX + leftColW + 0.12,
        y: contactY + 0.22,
        w: 0.012,
        h: contactH - 0.44,
        fill: { color: useLightClosing ? C.line : '334155' },
        line: { color: useLightClosing ? C.line : '334155', width: 0 },
      });

      const stepH = Math.min(0.35, (contactH - 0.32) / statutoryPairs.length);
      const ledgerStartY = contactY + Math.max(0.16, (contactH - statutoryPairs.length * stepH) / 2);
      const labelW = isComfort ? 0.84 : 0.78;
      statutoryPairs.forEach((pair, idx) => {
        const ry = ledgerStartY + idx * stepH;
        slide.addText(pair.k, {
          x: rightColX,
          y: ry,
          w: labelW,
          h: Math.max(0.22, stepH - 0.02),
          fontFace: KR,
          fontSize: isComfort ? 10.0 : 9.5,
          bold: true,
          color: muteFg,
          valign: 'middle',
          margin: 0,
        });
        slide.addText(pair.v, {
          x: rightColX + labelW,
          y: ry,
          w: Math.max(1.5, rightColW - labelW),
          h: Math.max(0.22, stepH - 0.02),
          fontFace: KR,
          fontSize: isComfort ? 10.8 : 10,
          bold: pair.k === '상호' || pair.k === '등록번호',
          color: primaryFg,
          valign: 'middle',
          shrinkText: true,
          margin: 0,
        });
      });
    }

    if (logoImg) {
      slide.addImage({
        data: logoImg.base64,
        x: mx + cw - 1.75,
        y: contactY + (contactH - 0.85) / 2,
        w: 1.45,
        h: 0.85,
        sizing: { type: 'contain', w: 1.45, h: 0.85 },
      });
    }
    afterBrokerY = contactY + contactH + 0.18;
    }
  } else if (logoImg) {
    slide.addImage({
      data: logoImg.base64,
      x: mx + cw - 1.45,
      y: brokerSectionY + 0.20,
      w: 1.45,
      h: 0.85,
      sizing: { type: 'contain', w: 1.45, h: 0.85 },
    });
    afterBrokerY = brokerSectionY + 1.15;
  }

  if (isBasicClosing) {
    // ── Basic IM: 하단 면책 안내 (기준일 명시 및 고대비 가독성 확보) ──
    const rawAsOf = String((input.data as any)?.documentDate || '2026.12.01').trim();
    const singleLineDisclaimer =
      `※ 면책 안내: 본 자료는 기준일(${rawAsOf}) 현재 확보 자료 기반 매수 검토 참고용이며 정확성·완전성을 보증하지 않습니다. 최종 조건은 공부·실사 결과에 따라 변경될 수 있으며 무단 복제·배포를 금합니다.`;
    slide.addText(singleLineDisclaimer, {
      x: mx,
      y: 6.24,
      w: cw,
      h: 0.48,
      fontFace: KR,
      fontSize: isComfort ? 10.2 : 9.5,
      color: useLightClosing ? C.body : 'CBD5E1',
      align: 'left',
      valign: 'middle',
      lineSpacingMultiple: 1.18,
      shrinkText: true,
      margin: 0,
    });
  } else {
    // ── Pro IM / 기본 마감: 5대 데이터 출처 표기 기준 + 법적 면책 조항 ──
    const defaultBadges = [
      { label: '✓ 공부확인', description: '등기부·대장 등 공적 장부 직접 확인' },
      { label: '★ 전문가검증', description: '세무사·감정평가사 등 전문가 확인' },
      { label: '▲ 매도인고지', description: '매도인이 구두 또는 서면으로 고지' },
      { label: '● 중개인입력', description: '중개인 현장 조사 및 경험 기반 입력' },
      { label: '◇ AI추정·가정', description: '시나리오 분석 및 AI 모델 추정' },
    ];
    const badges: Array<{ label: string; description?: string }> =
      Array.isArray(input.data?.badges) && input.data.badges.length > 0
        ? input.data.badges
        : defaultBadges;
    const rawAsOf = String((input.data as any)?.documentDate || '2026.12.01').trim();
    const rawDisclaimer = String(
      input.data?.disclaimer ||
        '본 자료는 투자 권유가 아니며, 기재된 정보의 정확성을 보증하지 않습니다.'
    ).trim();
    const disclaimerText = rawDisclaimer.includes('기준일') && !/\d{4}[.-]\d{2}[.-]\d{2}/.test(rawDisclaimer)
      ? rawDisclaimer.replace('기준일', `기준일(${rawAsOf})`)
      : rawDisclaimer;

    const legalStartY = Math.max(afterBrokerY, hasBrokerInfo ? 4.55 : 2.65);
    L.sub(slide, mx, legalStartY, cw, '데이터 출처 표기 및 법적 면책 고지', !useLightClosing);

    const badgeGap = 0.12;
    const badgeCount = Math.min(badges.length, 5);
    const badgeW = (cw - badgeGap * (badgeCount - 1)) / badgeCount;
    const badgeY = legalStartY + 0.34;
    const badgeH = 0.86;

    badges.slice(0, 5).forEach((b, idx) => {
      const bx = mx + idx * (badgeW + badgeGap);
      slide.addShape(isComfort || isSwiss ? 'rect' : 'roundRect', {
        x: bx,
        y: badgeY,
        w: badgeW,
        h: badgeH,
        ...(isComfort || isSwiss ? {} : { rectRadius: 0.04 }),
        fill: { color: cardBg },
        line: { color: cardBorder, width: 0.6 },
      });
      slide.addText(String(b.label || ''), {
        x: bx + 0.10,
        y: badgeY + 0.08,
        w: badgeW - 0.20,
        h: 0.26,
        fontFace: KR,
        fontSize: isComfort ? 9.8 : 9.5,
        bold: true,
        color: accentFg,
        margin: 0,
        shrinkText: true,
      });
      if (b.description) {
        slide.addText(String(b.description), {
          x: bx + 0.10,
          y: badgeY + 0.36,
          w: badgeW - 0.20,
          h: 0.44,
          fontFace: KR,
          fontSize: isComfort ? 9.6 : 8,
          color: muteFg,
          valign: 'top',
          margin: 0,
          shrinkText: true,
        });
      }
    });

    const discY = Math.min(badgeY + badgeH + 0.14, 5.96);
    const discH = Math.min(0.72, 6.70 - discY);
    slide.addShape(isComfort || isSwiss ? 'rect' : 'roundRect', {
      x: mx,
      y: discY,
      w: cw,
      h: discH,
      ...(isComfort || isSwiss ? {} : { rectRadius: 0.04 }),
      fill: { color: cardBg },
      line: { color: cardBorder, width: 0.6 },
    });
    slide.addText(disclaimerText, {
      x: mx + 0.20,
      y: discY + 0.06,
      w: cw - 0.40,
      h: discH - 0.12,
      fontFace: KR,
      fontSize: isComfort ? 10.0 : 9.5,
      color: primaryFg,
      valign: 'middle',
      lineSpacingMultiple: 1.24,
      shrinkText: true,
      margin: 0,
    });
  }

  if (input.watermarkText) L.watermark(slide, input.watermarkText, !useLightClosing);
  L.foot(slide, input.slideNum, input.docno, !useLightClosing);
  return { slide, warnings };
}
