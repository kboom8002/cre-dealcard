/**
 * @file src/lib/testguide/basic-im-uat-2tester-data.ts
 * @description Basic IM 상용화 UAT 2인 베타테스터(중개인 A / 기획자·직접생성 종합품질검수 B) 워크벤치 & R18 공진화 환류 SSOT
 */

export const QA_BASIC_IM_UAT_2TESTER_WORKBENCH_ID = 'qa-basic-im-uat-2tester-v1' as const;
export const QA_BASIC_IM_UAT_2TESTER_STORAGE_KEY = 'credeal-basic-im-2tester-uat-v1' as const;

export interface BasicImUat2TesterCheckItem {
  id: 'A1' | 'A2' | 'A3' | 'A4' | 'B1' | 'B2' | 'B3' | 'B4';
  testerRole: 'A' | 'B';
  title: string;
  severityOnFail: 'S0' | 'S1';
}

export const BASIC_IM_UAT_2TESTER_CHECK_ITEMS: readonly BasicImUat2TesterCheckItem[] = [
  {
    id: 'A1',
    testerRole: 'A',
    title: '실매물(또는 합성 키트) 첫 Basic IM 생성 & 공부·지적도·카카오맵 대조',
    severityOnFail: 'S1',
  },
  {
    id: 'A2',
    testerRole: 'A',
    title: 'Studio 구성/에디션 편집 · AI 다듬기 · 1:1 인쇄 미리보기 → PDF 저장',
    severityOnFail: 'S1',
  },
  {
    id: 'A3',
    testerRole: 'A',
    title: 'PPTX 다운로드 → 본인 PC MS PowerPoint 열람·편집·재저장',
    severityOnFail: 'S1',
  },
  {
    id: 'A4',
    testerRole: 'A',
    title: '블라인드(비공개) 자료·비공개 메모 분리 생성 · ?token= 고객 공유 링크 검증 (선택: 교차전달)',
    severityOnFail: 'S0',
  },
  {
    id: 'B1',
    testerRole: 'B',
    title: '직접 Basic IM 생성 & 데이터·산술·공적장부(면적·지적도·수익률·출처) 정합성 전수 검수',
    severityOnFail: 'S1',
  },
  {
    id: 'B2',
    testerRole: 'B',
    title: '블라인드 직접 생성·비공개 경계(번지·건물명·상호·비공개 메모·2인 이하 역산 0건) 및 공유 게이트 검증',
    severityOnFail: 'S0',
  },
  {
    id: 'B3',
    testerRole: 'B',
    title: '6종 에디션 심미성·서체·여백·PPTX↔PDF 1:1 일치 & PowerPoint 열람·편집·PDF 한글 Ctrl+F 검수',
    severityOnFail: 'S0',
  },
  {
    id: 'B4',
    testerRole: 'B',
    title: 'A4 실물 출력(컬러·흑백) 가독성 · 일반 UX/카피 완성도 종합 평가 (선택: 중개인 공유본 교차검수)',
    severityOnFail: 'S1',
  },
] as const;

export const BASIC_IM_COEVOLUTION_AXES = [
  'copy_persuasion_clarity',
  'fact_math_legal_integrity',
  'posture_audience_fit',
  'typography_editorial_craft',
  'dual_channel_parity',
] as const;

export const BASIC_IM_COEVOLUTION_DEFECT_CODES = [
  'FACT_OR_MATH_MISMATCH',
  'PERSONA_OR_BLIND_LEAK',
  'PPTX_PDF_PARITY_GAP',
  'LAYOUT_CLIP_OR_OVERFLOW',
  'TYPOGRAPHY_HIERARCHY_WEAKNESS',
  'JARGON_OR_HYPE_LEXICON',
  'INTER_SLIDE_TAUTOLOGY',
  'EDITORIAL_STYLE_PREFERENCE',
] as const;
