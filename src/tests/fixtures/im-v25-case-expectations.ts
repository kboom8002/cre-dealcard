/**
 * @file im-v25-case-expectations.ts
 * @description W5 — v2.5 홀드아웃 케이스별 산출물 기대값 (카피/사실/금지 분리).
 *
 * 카피를 의도적으로 다듬을 때는 이 파일의 `copy`만 고친다. `facts`(수치·고유 사실)와 `forbidden`(회귀 방지)은
 * 카피가 바뀌어도 유지돼야 하므로, 이쪽이 깨지면 문구 취향이 아니라 실제 결함이다.
 */
import { LIVE_LAND_SOURCE_LABEL, SYNTHETIC_LAND_SOURCE_LABEL } from '@/domain/building/mobile-im/pptx/binder/data-provenance';

export interface CaseExpectation {
  /** 수치·고유 사실 — 카피를 바꿔도 반드시 남아야 한다 */
  facts: readonly string[];
  /** 의도적 카피 — 문구를 바꾸는 라운드에서만 갱신 */
  copy: readonly string[];
  /** 재발 방지 — 어떤 채널에서도 나오면 안 되는 문자열 (과거 위원회 적발 결함) */
  forbidden: readonly string[];
  /** PPTX 슬라이드 XML 에도 적용할 항목 (HTML 만 검사하면 놓치는 채널 편차 방지) */
  pptx?: { contains?: readonly string[]; forbidden?: readonly string[] };
}

export const V25_CASE_EXPECTATIONS: Readonly<Record<string, CaseExpectation>> = {
  'IM-LIVE-02': {
    facts: [],
    copy: ['지상 업무공간', '전 층 매도인 자가사용 중'],
    forbidden: ['또는 임차 점유 중'],
  },
  'IM-LIVE-03': {
    facts: ['약 780평'],
    copy: ['가중평균 적용 검토', '지상(용적률 산입)', '지하 등 미산입'],
    forbidden: ['최소 구획 기준면적 초과', '도로지분 포함 매매가 기준'],
  },
  'IM-LIVE-04': {
    facts: ['7.95억 원', '가동률 82.0%, ADR 135,000원, RevPAR 110,700원'],
    copy: ['추정 영업총이익', '시설·계약 현황', '공중위생관리법 제3조의2'],
    forbidden: ['이며, 위탁운영계약은 잔여 3년이며,', '자산 규모 — 대지 118.0평', '협의 해지 조건 실사 확인) 조건'],
  },
  'IM-LIVE-05': {
    facts: ['1억 6,329만/평', '815㎡', '33.4%', '402.7%'],
    copy: [
      '인근 거래 사례 (중개인 제공 · 미검증)',
      '공실 임대 전환',
      '미검증 거래 3건 대비',
      '가치개선 여지',
      '계약 8개 호실 · 공실 2구간',
    ],
    forbidden: ['1,015㎡', '38.4%', '호실 기준 20.0%', '연식 확인'],
  },
  'IM-LIVE-06': {
    facts: [],
    copy: ['공실 현황 및 활용 검토', '공실 유지관리 내역', SYNTHETIC_LAND_SOURCE_LABEL.split(' (')[0]],
    forbidden: [LIVE_LAND_SOURCE_LABEL, '호실 기준 100.0%', '생성하지 않습니다'],
    pptx: {
      contains: [SYNTHETIC_LAND_SOURCE_LABEL.split(' (')[0]],
      forbidden: ['호실 기준 100.0%'],
    },
  },
  'IM-LIVE-07': {
    facts: [],
    copy: ['NDA 체결 후 제공합니다(합계는 본 장에서 공개)', '3호선 역 도보 5분 이내 접근성과'],
    forbidden: [
      '3호선 역세권 도보 5분 이내 접근성과',
      ') (중개인 제공 항목 제외)',
      '56.4%',
      '근린생활시설 56.4%',
      '102.9평',
      '276.2평',
    ],
  },
};
