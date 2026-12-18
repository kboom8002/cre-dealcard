/**
 * @file src/lib/testguide/basic-im-uat-2tester-data.ts
 * @description Basic IM 상용화 UAT 2인 베타테스터(중개인 A / 매수자·수신검수자 B) 워크벤치 & R18 공진화 환류 SSOT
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
    title: '블라인드(비공개) 자료·비공개 메모 분리 생성 → 테스터 B 전달 & 미승인 초안 격리',
    severityOnFail: 'S0',
  },
  {
    id: 'B1',
    testerRole: 'B',
    title: '사전 설명 없는 수신 화면 첫인상 · 핵심 수치(평당가·면적·수익률) 1분 신뢰도 검수',
    severityOnFail: 'S1',
  },
  {
    id: 'B2',
    testerRole: 'B',
    title: '블라인드 비공개 경계(번지·건물명·상호·비공개 메모·2인 이하 역산 0건) 교차 검증',
    severityOnFail: 'S0',
  },
  {
    id: 'B3',
    testerRole: 'B',
    title: '서체 미설치 PC MS PowerPoint 열람·수정(REH-OFFICE-EXT) & PDF 한글 Ctrl+F',
    severityOnFail: 'S0',
  },
  {
    id: 'B4',
    testerRole: 'B',
    title: 'A4 가로 실물 출력(컬러·흑백) 가독성 & PPTX↔PDF 면수·핵심 수치 일치 확인',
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
