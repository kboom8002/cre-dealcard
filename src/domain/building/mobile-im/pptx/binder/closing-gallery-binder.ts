/**
 * 클로징(closing)·갤러리(gallery) 섹션 데이터 바인더
 * W4: prepareDeck 에서 원문 그대로 이동(로직 변경 없음). 호출 순서는 pptx-renderer.ts 의 prepareDeck 이 보장한다.
 */
import { readBrokerExtras } from '../broker-extras-slides';
import { summarizeLeaseOccupancy } from '../../lease-vacancy';
import { extractImDisclosurePolicyFromBody } from '../../disclosure-policy';
import { readSellerContactFromBody } from '@/lib/deal-card/seller-contact';
import { GALLERY_EXCLUDE_CATEGORIES } from '../gallery-planner';
import type { GallerySlideSpec } from '../gallery-planner';
import { buildGalleryFallbackViewModel } from '../../viewmodel';
import { resolveElevatorSpec } from '../../../tri-state-specs';
import type { DeckBuildContext } from './deck-build-context';

/** B11 클로징 슬라이드 데이터 */
export function bindClosingSection(
  ctx: DeckBuildContext,
  companyName: string,
  docno: string,
): void {
  const { input, posture, layoutCtx, isBasicPreset, dataMap } = ctx;
  // 면책 조항과 provenance 배지 설명은 법적 고정 텍스트 (§10, §18)
  // 사용자 입력이 있으면 우선 적용, 없으면 기본값 사용
  const coverDocDate =
    typeof (dataMap['cover'] as any)?.documentDate === 'string' &&
    String((dataMap['cover'] as any).documentDate).trim()
      ? String((dataMap['cover'] as any).documentDate).trim()
      : new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10).replace(/-/g, '.');

  const disclaimerText = input.doc.body?.disclaimer
    ?? input.doc.body?.closingDisclaimer
    ?? `본 자료는 기준일(${coverDocDate}) 현재 확보 자료 기반 매수 검토 참고용이며 투자 권유가 아닙니다. 최종 조건은 공부 및 현장 실사 결과에 따라 달라질 수 있으며 무단 복제·배포를 금합니다.`;

  dataMap['closing'] = {
    title: input.doc.body?.closingTitle ?? '표기 기준 및 면책',
    content: '',
    tables: [],
    metrics: {},
    posture,
    documentDate: coverDocDate,
    isBlind: Boolean(input.doc.body?.is_blind || input.doc.body?.blind),
    disclaimer: disclaimerText,
    footerText: [companyName, docno].filter(Boolean).join(' · '),
    logoUrl: input.logoUrl,
    badges: input.doc.body?.provenanceBadges ?? [
      // §10 provenance 배지 — 법적 고정 라벨
      { label: '✓ 공부확인', description: '등기부·대장 등 공적 장부 직접 확인', score: '1.00' },
      { label: '★ 전문가검증', description: '세무사·감정평가사 등 전문가 확인', score: '0.95' },
      { label: '▲ 매도인고지', description: '매도인이 구두 또는 서면으로 고지', score: '0.65' },
      { label: '● 중개인입력', description: '중개인 현장 조사 및 경험 기반 입력', score: '0.60' },
      { label: '◇ AI추정·가정', description: '시나리오 분석 및 AI 모델 추정', score: '0.30' },
    ],
  };

  // 실제 DB 값만 사용 — 부재 필드는 '' → A10이 해당 행 생략 (Rule 34/37: 더미 플레이스홀더 금지)
  if (input.broker) {
    dataMap['closing'].brokerContact = {
      name: input.broker?.display_name?.trim() || '',
      representativeName: input.broker?.representative_name?.trim() || '',
      phone: input.broker?.phone?.trim() || '',
      email: input.broker?.email?.trim() || '',
      company: input.broker?.company_name?.trim() || '',
      registrationNo: input.broker?.registration_no?.trim() || '',
      officeAddress: input.broker?.office_address?.trim() || '',
    };
  }

  // Basic IM: 클로징 타이틀 및 브로커 연락처 (basic-im-guide §2 #9) + D2: closing_line 보존
  if (isBasicPreset) {
    dataMap['closing'].title = '문의 및 유의사항';
    (dataMap['closing'] as any).isBasicIm = true;
    (dataMap['closing'] as any).isV25 = layoutCtx.isV25;
    const closingLeases = Array.isArray(input.doc.body?.floor_leases) ? input.doc.body.floor_leases : [];
    const closingOcc = closingLeases.length > 0 ? summarizeLeaseOccupancy(closingLeases.filter(Boolean)) : null;
    const isAllVacantClosing = Boolean(
      closingOcc &&
      closingOcc.leased === 0 &&
      closingOcc.vacant > 0 &&
      Number(input.doc.body?.ssot_summary?.monthly_rent_total_manwon ?? 0) === 0,
    );
    (dataMap['closing'] as any).isAllVacant = isAllVacantClosing;
    (dataMap['closing'] as any).closingLine = readBrokerExtras(input.doc.body)?.closing_line ?? '';
    // 실제 DB 값만 사용 — 부재 필드는 '' → A10이 해당 행 생략 (Rule 34/37: 더미 플레이스홀더 금지)
    dataMap['closing'].brokerContact = {
      name: input.broker?.display_name?.trim() || '',
      representativeName: input.broker?.representative_name?.trim() || '',
      phone: input.broker?.phone?.trim() || '',
      email: input.broker?.email?.trim() || '',
      company: input.broker?.company_name?.trim() || '',
      registrationNo: input.broker?.registration_no?.trim() || '',
      officeAddress: input.broker?.office_address?.trim() || '',
    };
  }
  // 헌법 §1 (v1.1): IM 기본 공개 시 메모에서 추출한 소유주 연락처를 표시한다.
  const closingPolicy = extractImDisclosurePolicyFromBody(input.doc.body as Record<string, unknown> | null);
  const closingSellerContact = !closingPolicy.hideOwnerContact
    ? readSellerContactFromBody(input.doc.body as Record<string, unknown> | null)
    : null;
  if (closingSellerContact) {
    (dataMap['closing'] as any).sellerContact = closingSellerContact;
  }
}

/** B12 갤러리 슬라이드 데이터 */
export function bindGallerySections(
  ctx: DeckBuildContext,
  gallerySpecs: GallerySlideSpec[],
): void {
  const { input, posture, dataMap } = ctx;
  const specRowsForSinglePhoto = Array.isArray(dataMap['building']?.left?.rows)
    ? dataMap['building'].left.rows
    : [];
  const rentSummaryRowsForSinglePhoto = Array.isArray(dataMap['rentRoll']?.tableRows)
    ? dataMap['rentRoll'].tableRows
    : [];
  const galleryElevSpec = resolveElevatorSpec({
    buildingRegister: ctx.enrichment?.buildingRegister,
    brokerPhysicalInputs: input.doc.body?.broker_physical_inputs,
    ssotSummary: input.doc.body?.ssot_summary,
    heroCard: input.doc.body?.heroCard,
    building: input.building,
    ledgerApplied: input.doc.body?.ledgerApplied,
    floorsAbove: Number(
      ctx.enrichment?.buildingRegister?.floorsAbove ??
        input.doc.body?.ssot_summary?.floors_above ??
        input.building?.floors_above ??
        0,
    ),
  });
  const galleryElevatorCount =
    galleryElevSpec.status === 'confirmed' ? galleryElevSpec.count : undefined;
  // ── 갤러리 데이터 (v0.6.0: 동적 멀티 슬라이드 바인딩) ──
  if (gallerySpecs.length > 0) {
    gallerySpecs.forEach((spec) => {
      dataMap[spec.dataKey] = {
        kicker: spec.kicker,
        title: spec.title,
        content: '',
        tables: [],
        metrics: {},
        photos: spec.photos,
        photoUrls: spec.photos.map(p => p.url),
        layout: spec.layout,
        group: spec.group,
        posture,
        ...(galleryElevatorCount !== undefined ? { elevatorCount: galleryElevatorCount } : {}),
        specRows: specRowsForSinglePhoto,
        rentRollRows: rentSummaryRowsForSinglePhoto,
      };
    });
  }

  // 레거시 키 fallback (단일 gallery 호출 대응, 비표준 .wdp 필터링)
  const rawPhotoUrls = input.doc.body?.photo_urls ?? [];
  const rawPhotos = input.doc.body?.photos ?? [];
  const photoUrls = rawPhotoUrls.filter((u: string) => typeof u === 'string' && !u.toLowerCase().endsWith('.wdp'));
  const photos = rawPhotos.filter((p: any) => typeof p?.url === 'string' && !p.url.toLowerCase().endsWith('.wdp')
    && p.excluded !== true
    && !GALLERY_EXCLUDE_CATEGORIES.has(String(p.category || p.type || '').toLowerCase()));
  const galUrls = (gallerySpecs[0]?.photos.map(p => p.url) || (rawPhotos.length > 0 ? photos.map((p: any) => p.url) : photoUrls)).filter((u: string) => !u?.toLowerCase().endsWith('.wdp'));
  const galPhotos = (gallerySpecs[0]?.photos || photos).filter((p: any) => !p?.url?.toLowerCase().endsWith('.wdp'));
  dataMap['gallery'] = {
    title:
      galPhotos.length === 0 && galUrls.length === 0
        ? buildGalleryFallbackViewModel({ posture }).slideTitle
        : (gallerySpecs[0]?.title || '현장 사진'),
    kicker: (galPhotos.length === 0 && galUrls.length === 0) ? 'SITE INSPECTION' : (gallerySpecs[0]?.kicker || 'GALLERY'),
    content: '',
    tables: [],
    metrics: {},
    photoUrls: galUrls,
    photos: galPhotos,
    layout: gallerySpecs[0]?.layout,
    posture,
    ...(galleryElevatorCount !== undefined ? { elevatorCount: galleryElevatorCount } : {}),
    specRows: specRowsForSinglePhoto,
    rentRollRows: rentSummaryRowsForSinglePhoto,
  };
}
