# CRE DealCard — 중개인·수신자 UI/UX 파라메트릭 페르소나 카탈로그 (PPGT-Loop SSOT)

> **상태**: `exploratory_sandbox` (`status: provisional`, `populationShare: null` — 소표본 인간 중개인 베타 보정 전)
> **단일 진실 공급원(SSOT)**: `src/lib/qa/broker-ux-ppgt-loop.ts` ↔ `persona-catalog.json` ↔ 본 문서

## 1. 10대 마이크로 타겟 코호트 요약 (`BRK-UX-01` ~ `BRK-UX-10`)

| ID | 페르소나 | 베타 코호트 | 진입 채널 | 뷰포트 · 글씨크기 | GTM 가중치 |
|:---|:---|:---|:---|:---|:---:|
| `BRK-UX-01` | 김성훈 소장 (62세 · 단독 개업 · 큰글씨 첫 진입) | `A_senior_solo` | `workspace_dealcards` | 1400×880 · xlarge | 1.5 (`P0_conversion`) |
| `BRK-UX-02` | 박준영 대표 (48세 · 꼬마빌딩 전속 · 딜카드 3열 실전 발송) | `B_cre_practitioner` | `workspace_dealcards` | 1400×880 · compact | 1.5 (`P0_viral`) |
| `BRK-UX-03` | 최영철 이사 (57세 · 수익형 빌딩 · IM 작성 큰글씨 모드) | `A_senior_solo` | `workspace_im` | 1400×880 · xlarge | 1.5 (`P0_conversion`) |
| `BRK-UX-04` | 정현우 대표 (41세 · 사옥·개발 전문 · IM 9면 발표자료 검수) | `B_cre_practitioner` | `workspace_im` | 1400×880 · compact | 1.5 (`P0_conversion`) |
| `BRK-UX-05` | 윤미경 소장 (59세 · 근생 중개 · 고객 소통함 0건 첫 진입) | `A_senior_solo` | `workspace_inbox` | 1400×880 · normal | 1.2 (`P1_retention`) |
| `BRK-UX-06` | 한지민 팀장 (36세 · 중개법인 · 1180px 태블릿 2열 & 거버넌스) | `C_firm_ops` | `broker_home_4doors` | 1180×820 · compact | 1.2 (`OPS_foundation`) |
| `BRK-UX-07` | 오태석 대표 (52세 · 권역 브리핑 · 부동산뉴스 3열 작성) | `B_cre_practitioner` | `workspace_newsletter` | 1400×880 · compact | 1.2 (`P1_retention`) |
| `BRK-UX-08` | 강동현 실장 (45세 · 외근 임장 · 모바일 390x844 작업공간) | `B_cre_practitioner` | `workspace_dealcards` | 390×844 · normal | 1.5 (`P0_conversion`) |
| `BRK-UX-09` | 이병철 회장 (64세 · 현금 매수 VIP · 카톡 인앱 딜카드 수신) | `D_vip_recipient` | `kakao_inapp_recipient` | 375×660 · normal (카톡 인앱) | 1.5 (`P0_viral`) |
| `BRK-UX-10` | 서정민 상무 (54세 · 법인 사옥 매수 검토 · 카톡 인앱 모바일 IM 수신) | `D_vip_recipient` | `kakao_inapp_recipient` | 375×660 · normal (카톡 인앱) | 1.5 (`P0_conversion`) |

## 2. 23개 행동·도메인 차원 정의 (일반 18 + CRE 도메인 5)

| 차원 ID | 구분 | 한국어 정의 | 낮은 앵커 (`0.0`) | 높은 앵커 (`1.0`) | 매핑 축 |
|:---|:---|:---|:---|:---|:---|
| `G01_visual_acuity_font_need` | `general_consumer` | 큰글씨·고명도 시각 의존도 | 15px 표준 밀도에서도 빠르게 스캔 가능 | 21px 아주 크게 및 7:1 이상 고대비가 아니면 피로 즉시 누적 | `U2_visual_ergonomics` |
| `G02_cognitive_chunk_intolerance` | `general_consumer` | 첫 화면 정보 과부하 민감도 | 다중 툴바·필터가 있어도 필요한 버튼만 골라 클릭 | 첫 화면 청크가 4개를 넘으면 즉시 탐색 포기 | `U1_first10s_clarity` |
| `G03_jargon_aversion` | `general_consumer` | 영문 약어·추상 한자어 거부감 | OG·포스처·갱신 등 업계/IT 혼용어 수용 | 일상 동사형 한국어가 아니면 의미를 오해하거나 멈춤 | `U1_first10s_clarity`, `C1_provenance_honesty` |
| `G04_motor_precision_constraint` | `general_consumer` | 터치·클릭 오조작 취약도 | 정밀 마우스 포인팅 가능 | 44px 미만 버튼이나 인접 삭제 버튼에서 오터치 빈발 | `U2_visual_ergonomics`, `U3_flow_resilience` |
| `G05_time_scarcity_impatience` | `general_consumer` | 작업 시간 압박·조급성 | 세부 옵션을 천천히 검토하며 작성 | 90초 내 결과물 윤곽이 안 보이면 전화·수첩으로 회귀 | `U1_first10s_clarity`, `U3_flow_resilience` |
| `G06_error_recovery_anxiety` | `general_consumer` | 실수·데이터 유실 불안도 | 브라우저 뒤로가기·새로고침에도 침착하게 복구 | 자동저장·되돌리기 표시가 없으면 입력 내용 증발을 두려워함 | `U3_flow_resilience`, `C1_provenance_honesty` |
| `G07_empty_state_disorientation` | `general_consumer` | 빈 화면(0건) 막막함 민감도 | 빈 목록에서도 상단 생성 버튼을 스스로 탐색 | 0건 화면에 빈 검색창·필터가 떠 있으면 고장 난 화면으로 인식 | `U1_first10s_clarity` |
| `G08_nested_chrome_fatigue` | `general_consumer` | 다중 박스·장식 배지 피로도 | 테두리 중첩과 상태 배지를 구분해 인식 | 3중 보더·비클릭 배지를 버튼으로 착각해 반복 클릭 | `U1_first10s_clarity`, `U2_visual_ergonomics` |
| `G09_preview_causality_need` | `general_consumer` | 입력↔미리보기 즉각 인과 확인 욕구 | 폼 작성을 모두 마친 뒤 마지막에 미리보기 확인 | 한 글자 고칠 때마다 우측 고객 화면에서 스크롤 없이 즉시 확인 필요 | `U2_visual_ergonomics`, `C2_artifact_shareability` |
| `G10_mobile_inapp_Viewport_constraint` | `general_consumer` | 모바일 인앱 웹뷰 제약 노출도 | 데스크톱 와이드 모니터 전용 환경 | 카카오톡 인앱 뷰어(375x660) 및 가상 키보드 환경에서 주로 열람 | `U2_visual_ergonomics`, `U3_flow_resilience` |
| `G11_ai_hallucination_skepticism` | `general_consumer` | AI 과장·환각 경계심 | AI 초안을 가벼운 초벌 원고로 수용 | 근거 없는 수치·과장 수식어 1줄만 있어도 서비스 전체 불신 | `C1_provenance_honesty`, `C3_safe_domain_fit` |
| `G12_reputation_share_sensitivity` | `general_consumer` | 대외 발송물 품격·평판 민감도 | 내부 검토용이라 투박한 포맷도 무방 | 수신 화면에 내부 메모·어설픈 배지가 보이면 절대 고객에게 발송 불가 | `C2_artifact_shareability`, `C3_safe_domain_fit` |
| `G13_multi_step_drop_propensity` | `general_consumer` | 다단계 입력 이탈 성향 | 4단계 이상 폼도 순서대로 완주 | 단계 전환이 불명확하거나 중복 입력을 요구하면 즉시 중단 | `U1_first10s_clarity`, `U3_flow_resilience` |
| `G14_duplicate_cta_confusion` | `general_consumer` | 동일 시야 중복 버튼 혼란도 | 상·하단 동일 기능 버튼을 편의 단축키로 이해 | 같은 화면에 유사 버튼이 2개 있으면 무엇이 진짜인지 몰라 멈춤 | `U1_first10s_clarity` |
| `G15_progressive_option_preference` | `general_consumer` | 보조 옵션 접기(기본값 우선) 선호도 | 모든 세부 톤·필터 옵션을 처음부터 펼쳐서 제어 선호 | 기본값으로 바로 쓰고 필요할 때만 펼쳐 바꾸기를 선호 | `U1_first10s_clarity`, `U2_visual_ergonomics` |
| `G16_cross_device_continuity_need` | `general_consumer` | PC 작성↔모바일 현장 확인 연속성 요구 | 단일 기기에서만 업무 완결 | 사무실 PC에서 초안 작성 후 외근 중 스마트폰으로 즉시 이어서 발송 | `U3_flow_resilience`, `C2_artifact_shareability` |
| `G17_privacy_consent_caution` | `general_consumer` | 수신동의·스팸 오인 리스크 경계심 | 일반 단체 안내 발송에 익숙 | 수신거부·법정 고지·발송 대상 확인 없이는 발송 버튼을 누르지 않음 | `C1_provenance_honesty`, `C3_safe_domain_fit` |
| `G18_undo_reversibility_demand` | `general_consumer` | 발송 후 잠금·정정 가역성 요구도 | 발송 후 수정 필요 시 새 링크 재발송으로 대응 | 발송 링크 즉시 잠금·수치 정정 배너 제어가 안 되면 보안 불안 | `U3_flow_resilience`, `C3_safe_domain_fit` |
| `CRE01_blind_lot_leak_paranoia` | `cre_domain_extension` | 전속 매물 지번·건물명 유출 경계도(블라인드 보안) | 일반 공개 매물 위주라 개략 위치 노출 허용 | 티저 단계에서 번지수·상호가 노출되면 공동중개/타사 가로채기 치명타 | `C2_artifact_shareability`, `C3_safe_domain_fit` |
| `CRE02_yield_caprate_rigor` | `cre_domain_extension` | 임대수익률·면적(평/㎡) 정합성 엄격도 | 가격대·개략 평수 중심 탐색 | 보증금·월세·연면적·토지면적 기준이 흔들리면 전문성 즉시 실추 | `C1_provenance_honesty`, `C2_artifact_shareability` |
| `CRE03_statutory_disclosure_strictness` | `cre_domain_extension` | 공인중개사법 표시의무 준수 민감도 | 수신자 전용 요약 위주 열람 | 상호·등록번호·소재지·성명·연락처 누락 시 과태료 리스크로 즉시 중단 | `C1_provenance_honesty`, `C3_safe_domain_fit` |
| `CRE04_vip_etiquette_register_sensitivity` | `cre_domain_extension` | VIP 매수인 격식·무호명(Rule 1) 민감도 | 내부 작업 화면 위주라 고객 문체 비노출 | 수신 자료에 노골적 연령/직업 호명이나 가벼운 광고 문구가 있으면 불쾌 | `C2_artifact_shareability`, `C3_safe_domain_fit` |
| `CRE05_post_deal_link_revocation_urgency` | `cre_domain_extension` | 거래 종결·조건 변경 시 링크 차단 시급성 | 단순 시황 뉴스레터 독자 | 매도인 요청 즉시 보낸 링크를 잠그거나 정정 안내를 띄워야 함 | `U3_flow_resilience`, `C3_safe_domain_fit` |

## 3. 페르소나별 상세 프로파일 및 7단계 패턴 어트랙터

### BRK-UX-01: 김성훈 소장 (62세 · 단독 개업 · 큰글씨 첫 진입)
- **아키타입**: 수첩·전화 위주 시니어 공인중개사, Day-0 빈 화면 및 용어 장벽 검증
- **대상 경로**: `/broker/w/dealcards?fresh=1`
- **라우팅 5축**: 문해력=`senior_high`, 채널=`workspace_dealcards`, 모드=`creator_empty_day0`, 도메인=`income_yield`, 기기역할=`solo_senior_pc_xlarge`
- **일시 상태(Transient)**: 관계=`day0_first_login` / 제약="수첩에 적힌 서교동 근생 메모 1건을 처음 딜카드로 바꾸려 함 (보유 목록 0건)" / 노출=`unexposed_to_3col_workspace`
- **관측 차원 (16개)**: `G01_visual_acuity_font_need`=0.94, `G02_cognitive_chunk_intolerance`=0.92, `G03_jargon_aversion`=0.95, `G04_motor_precision_constraint`=0.88, `G05_time_scarcity_impatience`=0.80, `G06_error_recovery_anxiety`=0.89, `G07_empty_state_disorientation`=0.96, `G08_nested_chrome_fatigue`=0.90, `G09_preview_causality_need`=0.85, `G11_ai_hallucination_skepticism`=0.84, `G12_reputation_share_sensitivity`=0.91, `G13_multi_step_drop_propensity`=0.90, `G14_duplicate_cta_confusion`=0.93, `G15_progressive_option_preference`=0.91, `CRE01_blind_lot_leak_paranoia`=0.93, `CRE03_statutory_disclosure_strictness`=0.88
- **미관측·비적용 차원 (7개, TC23 `0.5` 대입 금지)**: `G10_mobile_inapp_Viewport_constraint`(`not_applicable_role`), `G16_cross_device_continuity_need`(`not_observed`), `G17_privacy_consent_caution`(`not_observed`), `G18_undo_reversibility_demand`(`not_observed`), `CRE02_yield_caprate_rigor`(`not_observed`), `CRE04_vip_etiquette_register_sensitivity`(`not_observed`), `CRE05_post_deal_link_revocation_urgency`(`not_observed`)
- **핵심(Core) 어트랙터 (`ATT-BRK01-CORE`)**: 빈 화면에서도 3초 안에 메모장·예시 넣기를 찾고 큰글씨로 안심 작성
  1. 딜카드 작업공간에 첫 진입한다
  2. 1열에 불필요한 빈 검색창·필터 없이 새 딜카드 만들기만 깔끔히 보인다
  3. 21px 아주 크게에서도 버튼 글씨가 한 글자도 잘리지 않는다
  4. 나만 보는 비공개·자동 저장 안내를 보고 안심하고 원본 메모를 적는다
  5. 예시 넣기로 4칸 구성을 즉시 이해한다
  6. 3열 고객 화면 미리보기에서 블라인드 결과를 확인한다
  7. 56px 카톡으로 보내기 버튼을 망설임 없이 찾는다
- **이탈경계(Boundary) 어트랙터 (`ATT-BRK01-BOUNDARY`)**: 빈 0건 목록의 검색·필터 소음 및 비클릭 AI 배지 오터치 이탈
  1. 보유 매물이 0건인데 1열에 검색창·간단히/자세히·필터가 가득 떠 있다
  2. 2열 메모장 위의 비클릭 AI 메모 생성 배지를 버튼인 줄 알고 여러 번 누른다
  3. 21px 확대 시 상단 탭이나 버튼 텍스트가 가로로 잘린다
  4. 영문 약어나 추상 한자어 버튼의 뜻을 몰라 멈춘다
  5. 입력한 메모가 손님에게 그대로 노출될까 봐 불안해진다
  6. 저장 여부를 알 수 없어 창을 닫지 못한다
  7. 결국 기존대로 카톡 텍스트만 직접 타이핑해 보내고 이탈한다
- **반증 조건(Falsification)**: 시니어 테스터 5명 중 2명 이상이 0건 화면에서 첫 입력 위치를 15초 내 찾지 못하면 가설 기각

### BRK-UX-02: 박준영 대표 (48세 · 꼬마빌딩 전속 · 딜카드 3열 실전 발송)
- **아키타입**: 강남·마포 중소형 빌딩 전속 중개 대표, 30초 딜카드 작성 및 3열 프리뷰 시인성 검증
- **대상 경로**: `/broker/w/dealcards`
- **라우팅 5축**: 문해력=`mid`, 채널=`workspace_dealcards`, 모드=`creator_populated_edit`, 도메인=`income_yield`, 기기역할=`boutique_rep_desktop_3col`
- **일시 상태(Transient)**: 관계=`active_listing_broker` / 제약="전속 확보 직후 90초 안에 지번 없는 블라인드 카톡 카드를 검수·발송해야 함" / 노출=`sample_or_memo_filled_3col`
- **관측 차원 (10개)**: `G01_visual_acuity_font_need`=0.48, `G02_cognitive_chunk_intolerance`=0.82, `G03_jargon_aversion`=0.78, `G05_time_scarcity_impatience`=0.94, `G08_nested_chrome_fatigue`=0.88, `G09_preview_causality_need`=0.95, `G12_reputation_share_sensitivity`=0.96, `CRE01_blind_lot_leak_paranoia`=0.97, `CRE02_yield_caprate_rigor`=0.91, `CRE04_vip_etiquette_register_sensitivity`=0.93
- **미관측·비적용 차원 (13개, TC23 `0.5` 대입 금지)**: `G04_motor_precision_constraint`(`not_observed`), `G06_error_recovery_anxiety`(`not_observed`), `G07_empty_state_disorientation`(`not_observed`), `G10_mobile_inapp_Viewport_constraint`(`not_applicable_role`), `G11_ai_hallucination_skepticism`(`not_observed`), `G13_multi_step_drop_propensity`(`not_observed`), `G14_duplicate_cta_confusion`(`not_observed`), `G15_progressive_option_preference`(`not_observed`), `G16_cross_device_continuity_need`(`not_observed`), `G17_privacy_consent_caution`(`not_observed`), `G18_undo_reversibility_demand`(`not_observed`), `CRE03_statutory_disclosure_strictness`(`not_observed`), `CRE05_post_deal_link_revocation_urgency`(`not_observed`)
- **핵심(Core) 어트랙터 (`ATT-BRK02-CORE`)**: 평탄화된 2열 입력과 스크롤 없는 3열 카톡 말풍선 즉시 대조
  1. 매물 유형(임대수익용/사옥용/신축·개발용)과 예시 넣기를 한 줄 헤더에서 조작한다
  2. 평탄화된 카톡 썸네일·한 줄 제목 4칸을 시선 걸림 없이 수정한다
  3. 3열 헤더의 모두/카톡/받는 화면 탭으로 뷰를 즉시 전환한다
  4. 중복 실시간 미리보기 박스 없이 첫 화면에서 카톡 카드 전체를 한눈에 본다
  5. 3열 카드를 클릭해 2열 해당 입력칸으로 즉시 포커스 이동한다
  6. 상세 지번이 마스킹되고 가격대가 밴드로 안전하게 표시됨을 확인한다
  7. 하단 56px 카톡으로 보내기로 발송 전 최종 시트를 연다
- **이탈경계(Boundary) 어트랙터 (`ATT-BRK02-BOUNDARY`)**: 3열 상단 크롬 비대화로 프리뷰가 잘리거나 상세 번지가 노출되어 발송 포기
  1. 2열에 블라인드 딜카드 편집 중간 카드와 4중 테두리가 겹쳐 답답하다
  2. 3열 상단에 실시간 미리보기 박스와 뷰 전환 박스가 이중으로 쌓여 카톡 카드가 반쯤 잘린다
  3. 단독 한자어 버튼(적용)이 무엇을 덮어쓰는지 불분명하다
  4. 메모 속 번지수나 소유주 이름이 카드 문구에 남는다
  5. 사옥용/신축용 전환 시 면적 기준(연면적/토지면적) 안내가 안 보인다
  6. 매번 스크롤해 카드를 확인하다 피로가 누적된다
  7. 카톡 전송 직전 신뢰를 잃고 창을 닫는다
- **반증 조건(Falsification)**: 1400x880 데스크톱에서 스크롤 없이 3열 프리뷰 핵심 카드가 시작점 150px 이내에 들어오지 않으면 기각

### BRK-UX-03: 최영철 이사 (57세 · 수익형 빌딩 · IM 작성 큰글씨 모드)
- **아키타입**: 수익형 근생·메디컬 빌딩 전문 중개사, 21px xlarge에서 IM 4단계 탭 및 준비도 바 검증
- **대상 경로**: `/broker/w/im`
- **라우팅 5축**: 문해력=`senior_high`, 채널=`workspace_im`, 모드=`creator_populated_edit`, 도메인=`income_yield`, 기기역할=`solo_senior_pc_xlarge`
- **일시 상태(Transient)**: 관계=`repeat_im_author` / 제약="21px 큰글씨 설정 상태에서 주소 조회·희망매매가·임대현황을 점검하고 모바일 IM을 발행" / 노출=`im_step1_specs_active`
- **관측 차원 (8개)**: `G01_visual_acuity_font_need`=0.91, `G02_cognitive_chunk_intolerance`=0.87, `G03_jargon_aversion`=0.89, `G04_motor_precision_constraint`=0.85, `G08_nested_chrome_fatigue`=0.86, `G09_preview_causality_need`=0.90, `CRE02_yield_caprate_rigor`=0.95, `CRE03_statutory_disclosure_strictness`=0.90
- **미관측·비적용 차원 (15개, TC23 `0.5` 대입 금지)**: `G05_time_scarcity_impatience`(`not_observed`), `G06_error_recovery_anxiety`(`not_observed`), `G07_empty_state_disorientation`(`not_observed`), `G10_mobile_inapp_Viewport_constraint`(`not_applicable_role`), `G11_ai_hallucination_skepticism`(`not_observed`), `G12_reputation_share_sensitivity`(`not_observed`), `G13_multi_step_drop_propensity`(`not_observed`), `G14_duplicate_cta_confusion`(`not_observed`), `G15_progressive_option_preference`(`not_observed`), `G16_cross_device_continuity_need`(`not_observed`), `G17_privacy_consent_caution`(`not_observed`), `G18_undo_reversibility_demand`(`not_observed`), `CRE01_blind_lot_leak_paranoia`(`not_observed`), `CRE04_vip_etiquette_register_sensitivity`(`not_observed`), `CRE05_post_deal_link_revocation_urgency`(`not_observed`)
- **핵심(Core) 어트랙터 (`ATT-BRK03-CORE`)**: 딜카드와 동일한 매물 유형 용어 및 1줄 스텝 바·준비도 칩으로 무마찰 IM 완성
  1. IM 작업공간 진입 시 1줄 스텝 바(1. 기본정보 ~ 4. 사진·발행)가 한눈에 들어온다
  2. 체험 예시 배너가 자극적 검정색이 아닌 차분한 안내로 표시된다
  3. 딜카드와 똑같은 매물 유형 제목 아래 3가지 유형을 고른다
  4. 주소로 건물 정보 자동 채우기와 희망 매매가를 입력한다
  5. 3열 상단 준비도 바에서 채워진 항목과 큰 화면 링크를 한 줄에서 확인한다
  6. 21px 확대에서도 가로 스크롤이나 버튼 잘림이 전혀 없다
  7. 하단 IM 만들기 주 행동 버튼으로 즉시 발행한다
- **이탈경계(Boundary) 어트랙터 (`ATT-BRK03-BOUNDARY`)**: 2줄 비대 탭·검정 경고 배너·용어 불일치로 인한 시니어 작성 포기
  1. 상단 4단계 탭이 2줄 높이를 차지하고 바로 아래 건물 기본 정보 제목이 또 반복된다
  2. 검정색 샘플 배너가 에러 경고처럼 보여 당황한다
  3. 딜카드에서는 매물 유형이던 항목이 어떤 매물인가요?로 다르게 적혀 있다
  4. 3열에 실시간 미리보기 박스와 2줄 준비도 칩이 쌓여 실제 IM 표지가 아래로 밀린다
  5. 21px 확대 시 버튼 텍스트가 잘리거나 가로 스크롤이 생겼다
  6. 어디까지 입력했는지 파악하기 어렵다
  7. 작성을 멈추고 기존 워드/엑셀 양식으로 돌아간다
- **반증 조건(Falsification)**: 21px xlarge 모드에서 clippedButtons > 0 또는 sub44Buttons > 0 발생 시 즉시 과락

### BRK-UX-04: 정현우 대표 (41세 · 사옥·개발 전문 · IM 9면 발표자료 검수)
- **아키타입**: 법인 사옥·신축부지 전문 중개 대표, Basic IM 9면 슬라이드 프리뷰 및 PPTX 다운로드 위계 검증
- **대상 경로**: `/broker/w/im`
- **라우팅 5축**: 문해력=`expert`, 채널=`workspace_im`, 모드=`creator_populated_edit`, 도메인=`owner_occupied_hq`, 기기역할=`boutique_rep_desktop_3col`
- **일시 상태(Transient)**: 관계=`power_im_creator` / 제약="법인 대표 미팅 10분 전 9면 발표자료 슬라이드 구성을 검수하고 PPTX를 내려받아야 함" / 노출=`im_slides_tab_switched`
- **관측 차원 (7개)**: `G02_cognitive_chunk_intolerance`=0.76, `G05_time_scarcity_impatience`=0.92, `G09_preview_causality_need`=0.96, `G11_ai_hallucination_skepticism`=0.94, `G12_reputation_share_sensitivity`=0.97, `CRE02_yield_caprate_rigor`=0.96, `CRE04_vip_etiquette_register_sensitivity`=0.95
- **미관측·비적용 차원 (16개, TC23 `0.5` 대입 금지)**: `G01_visual_acuity_font_need`(`not_observed`), `G03_jargon_aversion`(`not_observed`), `G04_motor_precision_constraint`(`not_observed`), `G06_error_recovery_anxiety`(`not_observed`), `G07_empty_state_disorientation`(`not_observed`), `G08_nested_chrome_fatigue`(`not_observed`), `G10_mobile_inapp_Viewport_constraint`(`not_applicable_role`), `G13_multi_step_drop_propensity`(`not_observed`), `G14_duplicate_cta_confusion`(`not_observed`), `G15_progressive_option_preference`(`not_observed`), `G16_cross_device_continuity_need`(`not_observed`), `G17_privacy_consent_caution`(`not_observed`), `G18_undo_reversibility_demand`(`not_observed`), `CRE01_blind_lot_leak_paranoia`(`not_observed`), `CRE03_statutory_disclosure_strictness`(`not_observed`), `CRE05_post_deal_link_revocation_urgency`(`not_observed`)
- **핵심(Core) 어트랙터 (`ATT-BRK04-CORE`)**: 3열 헤더에서 발표자료 9면 전환 즉시 슬라이드 카드 확인 및 명확한 주·부 액션 위계
  1. 3열 헤더의 발표자료 탭을 1클릭으로 전환한다
  2. 스크롤 없이 첫 화면에서 표지·핵심 슬라이드 구성이 선명하게 보인다
  3. 슬라이드 카드를 클릭해 2열 해당 입력 섹션으로 바로 이동한다
  4. 하단 56px IM 만들기 주 버튼과 PPTX 받기·PDF 저장·발표자료 꾸미기 보조 줄이 명확히 구분된다
  5. 회피 문구나 더미 수치 없이 공적장부·입력 제원이 정확히 반영된다
  6. 발표자료 꾸미기 진입 경로가 직관적이다
  7. 미팅용 제안서를 3분 안에 완성한다
- **이탈경계(Boundary) 어트랙터 (`ATT-BRK04-BOUNDARY`)**: 하단 주·부 CTA 경쟁 및 슬라이드 프리뷰 가시성 저하로 인한 불신
  1. 하단에 비슷한 크기의 진한 버튼 여러 개가 경쟁해 무엇을 먼저 눌러야 할지 헷갈린다
  2. 발표자료 탭을 눌러도 상단 배지들에 가려 슬라이드가 한눈에 안 들어온다
  3. 더미/회피 문구가 슬라이드에 섞여 나온다
  4. 슬라이드 클릭과 편집기 탭 연동이 끊긴다
  5. PPTX 다운로드 위치를 찾지 못한다
  6. 법인 고객 미팅 자료로 쓰기 부적합하다고 판단한다
  7. 수작업 PPT 템플릿으로 복귀한다
- **반증 조건(Falsification)**: 발표자료 탭 전환 시 슬라이드 프리뷰 미렌더링 또는 poisonToken > 0 발생 시 기각

### BRK-UX-05: 윤미경 소장 (59세 · 근생 중개 · 고객 소통함 0건 첫 진입)
- **아키타입**: 단골 매수인 카톡 관리 중심 중개사, 소통함 0건 초기 화면의 중복 버튼 제거 및 안내 명확성 검증
- **대상 경로**: `/broker/w/inbox`
- **라우팅 5축**: 문해력=`senior_high`, 채널=`workspace_inbox`, 모드=`creator_empty_day0`, 도메인=`blind_security_crm`, 기기역할=`boutique_rep_desktop_3col`
- **일시 상태(Transient)**: 관계=`day0_crm_setup` / 제약="아직 도착한 IM 요청이 0건인 상태에서 첫 VIP 고객을 등록하거나 명단을 올리려 함" / 노출=`inbox_zero_threads`
- **관측 차원 (8개)**: `G01_visual_acuity_font_need`=0.84, `G02_cognitive_chunk_intolerance`=0.91, `G03_jargon_aversion`=0.88, `G07_empty_state_disorientation`=0.95, `G14_duplicate_cta_confusion`=0.96, `G17_privacy_consent_caution`=0.86, `G18_undo_reversibility_demand`=0.87, `CRE05_post_deal_link_revocation_urgency`=0.85
- **미관측·비적용 차원 (15개, TC23 `0.5` 대입 금지)**: `G04_motor_precision_constraint`(`not_observed`), `G05_time_scarcity_impatience`(`not_observed`), `G06_error_recovery_anxiety`(`not_observed`), `G08_nested_chrome_fatigue`(`not_observed`), `G09_preview_causality_need`(`not_observed`), `G10_mobile_inapp_Viewport_constraint`(`not_applicable_role`), `G11_ai_hallucination_skepticism`(`not_observed`), `G12_reputation_share_sensitivity`(`not_observed`), `G13_multi_step_drop_propensity`(`not_observed`), `G15_progressive_option_preference`(`not_observed`), `G16_cross_device_continuity_need`(`not_observed`), `CRE01_blind_lot_leak_paranoia`(`not_observed`), `CRE02_yield_caprate_rigor`(`not_observed`), `CRE03_statutory_disclosure_strictness`(`not_observed`), `CRE04_vip_etiquette_register_sensitivity`(`not_observed`)
- **핵심(Core) 어트랙터 (`ATT-BRK05-CORE`)**: 0건 화면에서 단일 + 고객 직접 등록 카드와 명확한 2·3열 역할 안내로 즉시 시작
  1. 고객 소통함에 처음 들어간다
  2. 1열에 빈 검색창·0건 필터 탭·중복 상단 버튼 없이 단일 안내 카드만 깔끔히 보인다
  3. + 고객 직접 등록과 엑셀·명단 대량 등록 중 원하는 방식을 바로 고른다
  4. 2열은 발송·승인 응대 안내, 3열은 열람 횟수·통화 메모·보낸 링크 잠금 역할 안내로 구분되어 이해된다
  5. 좌측/우측 같은 방향 지시어 없이 모바일·데스크톱 어디서나 문구가 자연스럽다
  6. 고객 등록 모달에서 엑셀·명단 대량 등록 탭으로도 지연 없이 전환된다
  7. 첫 VIP 매수 고객 등록을 마친다
- **이탈경계(Boundary) 어트랙터 (`ATT-BRK05-BOUNDARY`)**: 0건인데 8개 빈 필터 컨트롤과 상·하단 이중 고객 등록 버튼에 압도되어 이탈
  1. 고객이 0명인데 상단 + 고객 등록과 하단 + 고객 직접 등록 두 개가 동시에 보인다
  2. 전체 0, 승인 대기 0, 집중 열람 등 5개 빈 탭과 검색창·뷰 토글이 시선을 어지럽힌다
  3. 2열에 선택된 고객이 없습니다라는 차가운 시스템 문구가 뜬다
  4. 3열도 2열과 똑같은 문장을 동어반복해 왜 3열이 있는지 모른다
  5. 어느 등록 버튼을 눌러야 맞는 건지 망설인다
  6. 복잡한 고객관리 프로그램이라 느끼고 창을 닫는다
  7. 다시 개인 휴대폰 연락처·카톡방 메모만 사용한다
- **반증 조건(Falsification)**: 0건 상태에서 동일 시야 내 고객 등록 버튼이 2개 이상 노출되거나 빈 필터 칩이 보이면 기각

### BRK-UX-06: 한지민 팀장 (36세 · 중개법인 · 1180px 태블릿 2열 & 거버넌스)
- **아키타입**: 빌딩중개법인 팀장, 노트북/태블릿 1180x820 2열 레이아웃 및 미리보기 서랍·용어 통일 검증
- **대상 경로**: `/broker`
- **라우팅 5축**: 문해력=`expert`, 채널=`broker_home_4doors`, 모드=`operator_governance`, 도메인=`blind_security_crm`, 기기역할=`firm_teamlead_tablet_2col`
- **일시 상태(Transient)**: 관계=`multi_listing_team_lead` / 제약="1180x820 서브 노트북/태블릿에서 홈 4대 문 현황 배지를 점검하고 딜카드 미리보기 서랍을 열람" / 노출=`home_to_2col_workspace_drawer`
- **관측 차원 (8개)**: `G02_cognitive_chunk_intolerance`=0.75, `G03_jargon_aversion`=0.72, `G05_time_scarcity_impatience`=0.90, `G09_preview_causality_need`=0.88, `G16_cross_device_continuity_need`=0.91, `G18_undo_reversibility_demand`=0.94, `CRE03_statutory_disclosure_strictness`=0.92, `CRE05_post_deal_link_revocation_urgency`=0.95
- **미관측·비적용 차원 (15개, TC23 `0.5` 대입 금지)**: `G01_visual_acuity_font_need`(`not_observed`), `G04_motor_precision_constraint`(`not_observed`), `G06_error_recovery_anxiety`(`not_observed`), `G07_empty_state_disorientation`(`not_observed`), `G08_nested_chrome_fatigue`(`not_observed`), `G10_mobile_inapp_Viewport_constraint`(`not_applicable_role`), `G11_ai_hallucination_skepticism`(`not_observed`), `G12_reputation_share_sensitivity`(`not_observed`), `G13_multi_step_drop_propensity`(`not_observed`), `G14_duplicate_cta_confusion`(`not_observed`), `G15_progressive_option_preference`(`not_observed`), `G17_privacy_consent_caution`(`not_observed`), `CRE01_blind_lot_leak_paranoia`(`not_observed`), `CRE02_yield_caprate_rigor`(`not_observed`), `CRE04_vip_etiquette_register_sensitivity`(`not_observed`)
- **핵심(Core) 어트랙터 (`ATT-BRK06-CORE`)**: 홈 4대 문 상태 배지 즉시 파악 및 1180px 2열 미리보기 서랍 무결성
  1. 홈 화면에서 발행·보유·요청 대기 건수 배지와 이어서 하기 바를 3초 안에 스캔한다
  2. 상단 사용법 버튼과 내 프로필·사무소 설정이 명확히 구분된다
  3. 딜카드 진입 시 1180px 뷰포트에서 2열 편집기와 미리보기 열기 버튼이 깔끔히 배치된다
  4. 하단 고정 주 행동 미러 바(카톡으로 보내기)가 잘림 없이 노출된다
  5. 미리보기 열기 클릭 시 우측 슬라이드오버 서랍이 부드럽게 열린다
  6. 가로 오버플로 0px 및 모든 버튼 44px 이상 터치 타깃이 유지된다
  7. 4대 작업공간 간 상단 탭 전환이 일관되게 동작한다
- **이탈경계(Boundary) 어트랙터 (`ATT-BRK06-BOUNDARY`)**: 중간 해상도(1180px)에서 3열 우겨넣기 오버플로 또는 주 행동 버튼 실종
  1. 1180px 화면에서 열 너비가 좁아져 버튼 글씨가 줄바꿈 깨짐·잘림을 일으킨다
  2. 3열이 숨겨졌는데 주 행동 버튼 미러도 안 보여 발송할 방법이 없다
  3. 홈에서는 도움말이던 버튼이 작업공간에서는 사용법으로 흔들린다
  4. 미리보기 서랍을 열었을 때 닫기 배경이나 닫기 버튼이 없다
  5. 가로 스크롤바가 발생한다
  6. 회의 중 시연 흐름이 끊긴다
  7. 팀 도입을 보류한다
- **반증 조건(Falsification)**: 1180x820 뷰포트에서 primaryAction 미노출 또는 미리보기 서랍 토글 실패 시 기각

### BRK-UX-07: 오태석 대표 (52세 · 권역 브리핑 · 부동산뉴스 3열 작성)
- **아키타입**: 월간·주간 상권 리포트로 건물주·매수인 관계를 유지하는 중개 대표, 뉴스레터 뺄셈 UX 검증
- **대상 경로**: `/broker/w/newsletter`
- **라우팅 5축**: 문해력=`mid`, 채널=`workspace_newsletter`, 모드=`creator_populated_edit`, 도메인=`market_briefing`, 기기역할=`boutique_rep_desktop_3col`
- **일시 상태(Transient)**: 관계=`monthly_briefing_author` / 제약="지난 발행호 0건 상태에서 이번 달 뉴스레터 표지·AI 초안·핵심 이슈 5선을 빠르게 구성" / 노출=`newsletter_step1_and_step2`
- **관측 차원 (9개)**: `G02_cognitive_chunk_intolerance`=0.85, `G03_jargon_aversion`=0.84, `G08_nested_chrome_fatigue`=0.87, `G09_preview_causality_need`=0.92, `G11_ai_hallucination_skepticism`=0.90, `G12_reputation_share_sensitivity`=0.93, `G15_progressive_option_preference`=0.92, `G17_privacy_consent_caution`=0.91, `CRE04_vip_etiquette_register_sensitivity`=0.94
- **미관측·비적용 차원 (14개, TC23 `0.5` 대입 금지)**: `G01_visual_acuity_font_need`(`not_observed`), `G04_motor_precision_constraint`(`not_observed`), `G05_time_scarcity_impatience`(`not_observed`), `G06_error_recovery_anxiety`(`not_observed`), `G07_empty_state_disorientation`(`not_observed`), `G10_mobile_inapp_Viewport_constraint`(`not_applicable_role`), `G13_multi_step_drop_propensity`(`not_observed`), `G14_duplicate_cta_confusion`(`not_observed`), `G16_cross_device_continuity_need`(`not_observed`), `G18_undo_reversibility_demand`(`not_observed`), `CRE01_blind_lot_leak_paranoia`(`not_observed`), `CRE02_yield_caprate_rigor`(`not_observed`), `CRE03_statutory_disclosure_strictness`(`not_observed`), `CRE05_post_deal_link_revocation_urgency`(`not_observed`)
- **핵심(Core) 어트랙터 (`ATT-BRK07-CORE`)**: 시황 톤·말투 기본값 접기와 3열 실시간 소식지 프리뷰로 5분 만에 월간호 완성
  1. 1열에서 지난 발행호가 없을 때 빈 검색창 없이 이번 달 뉴스레터 새로 쓰기와 주기만 깔끔히 본다
  2. 표지 제목을 입력하거나 추천 제목을 눌러 즉시 3열 프리뷰에 반영한다
  3. 2. 내용 탭에서 AI로 초안 쓰기 카드가 단일 보더로 정돈되어 있고 시황 톤·말투는 1줄 요약으로 접혀 있다
  4. 필요할 때만 시황 톤·말투 토글을 펼쳐 조정한다
  5. AI로 이슈 5선 다시 고르기 등 쉬운 한국어 동사 버튼으로 기사를 재구성한다
  6. 3열 고객 화면 미리보기에서 표지·통계 카드가 첫 화면에 시원하게 보인다
  7. 하단 56px 구독자에게 보내기 주 버튼으로 발송 단계로 넘어간다
- **이탈경계(Boundary) 어트랙터 (`ATT-BRK07-BOUNDARY`)**: AI 초안 카드 내 6개 톤 칩 상시 노출·중첩 박스·한자어 버튼으로 인한 피로
  1. 1열에 지난 발행호 0건인데 검색창과 보기 토글이 불필요하게 자리를 차지한다
  2. AI 초안 카드 안에 또 회색 박스가 들어 있고 거래 온도 3개·말투 3개 칩이 항상 펼쳐져 있다
  3. 제목 바로 아래 제목을 반복 설명하는 에코 문장이 세로 공간을 낭비한다
  4. 맞춤 이슈 갱신·자동 재구성 같은 무거운 한자어 버튼이 부담스럽다
  5. 3열 상단 여백이 두꺼워 프리뷰 본문이 아래로 밀린다
  6. 매달 보내기엔 손이 너무 많이 간다고 느낀다
  7. 뉴스레터 발행을 포기한다
- **반증 조건(Falsification)**: AI 초안 카드에서 보조 톤·말투 칩이 기본 접힘(hidden) 처리되지 않거나 3열 크롬 > 150px이면 기각

### BRK-UX-08: 강동현 실장 (45세 · 외근 임장 · 모바일 390x844 작업공간)
- **아키타입**: 현장 임장 직후 스마트폰으로 매물 메모를 등록·확인하는 기동형 중개사, 모바일 390px 인체공학 검증
- **대상 경로**: `/broker/w/dealcards?tab=editor`
- **라우팅 5축**: 문해력=`mid`, 채널=`workspace_dealcards`, 모드=`creator_populated_edit`, 도메인=`value_add_dev`, 기기역할=`mobile_field_broker`
- **일시 상태(Transient)**: 관계=`on_site_field_visit` / 제약="현장 주차장에서 한 손(엄지)으로 390x844 모바일 편집기와 미리보기 탭을 오가며 딜카드 점검" / 노출=`mobile_editor_tab_active`
- **관측 차원 (6개)**: `G01_visual_acuity_font_need`=0.68, `G04_motor_precision_constraint`=0.90, `G05_time_scarcity_impatience`=0.93, `G10_mobile_inapp_Viewport_constraint`=0.88, `G16_cross_device_continuity_need`=0.95, `CRE01_blind_lot_leak_paranoia`=0.92
- **미관측·비적용 차원 (17개, TC23 `0.5` 대입 금지)**: `G02_cognitive_chunk_intolerance`(`not_observed`), `G03_jargon_aversion`(`not_observed`), `G06_error_recovery_anxiety`(`not_observed`), `G07_empty_state_disorientation`(`not_observed`), `G08_nested_chrome_fatigue`(`not_observed`), `G09_preview_causality_need`(`not_observed`), `G11_ai_hallucination_skepticism`(`not_observed`), `G12_reputation_share_sensitivity`(`not_observed`), `G13_multi_step_drop_propensity`(`not_observed`), `G14_duplicate_cta_confusion`(`not_observed`), `G15_progressive_option_preference`(`not_observed`), `G17_privacy_consent_caution`(`not_observed`), `G18_undo_reversibility_demand`(`not_observed`), `CRE02_yield_caprate_rigor`(`not_observed`), `CRE03_statutory_disclosure_strictness`(`not_observed`), `CRE04_vip_etiquette_register_sensitivity`(`not_observed`), `CRE05_post_deal_link_revocation_urgency`(`not_observed`)
- **핵심(Core) 어트랙터 (`ATT-BRK08-CORE`)**: 390px 한 손 엄지 조작 무결성(>=44px, 가로 넘침 0px) 및 채우기/미리보기 즉시 전환
  1. 390x844 스마트폰에서 딜카드 편집 화면을 연다
  2. 가로 스크롤 넘침(0px)과 버튼 잘림 없이 한 열에 정돈되어 보인다
  3. 상단 ‹ 목록 버튼과 채우기/미리보기 세그먼트 탭이 모두 44px 이상이다
  4. 하단 카톡으로 보내기 고정 바가 엄지 도달 영역에 선명히 떠 있다
  5. 미리보기 탭을 누르면 고객 화면 미리보기로 즉시 전환된다
  6. 하단 5탭 네비게이션으로 다른 작업공간 이동도 막힘이 없다
  7. 현장에서 바로 매수인에게 카톡 링크를 발송한다
- **이탈경계(Boundary) 어트랙터 (`ATT-BRK08-BOUNDARY`)**: 모바일 가로 넘침·작은 버튼 오터치·하단 버튼 화면 잠식으로 포기
  1. 모바일에서 데스크톱 툴바가 삐져나와 좌우로 화면이 흔들린다
  2. 36px짜리 작은 버튼을 누르려다 옆의 삭제 버튼을 잘못 누른다
  3. 하단 고정 버튼들이 화면의 35% 이상을 가려 입력칸이 안 보인다
  4. 미리보기로 갔다가 다시 편집 화면으로 돌아오는 길을 잃는다
  5. 콘솔/런타임 에러로 입력이 멈춘다
  6. 사무실 복귀 후 하자며 미루다 타이밍을 놓친다
  7. 모바일 웹 접속을 중단한다
- **반증 조건(Falsification)**: 390x844에서 horizontalOverflowPx > 2 또는 sub44Buttons > 0이면 즉시 과락

### BRK-UX-09: 이병철 회장 (64세 · 현금 매수 VIP · 카톡 인앱 딜카드 수신)
- **아키타입**: 중개인 카톡 링크로 /dc/[id] 블라인드 딜카드를 열어보는 현금 매수 고객, 인앱 웹뷰·Rule 1·키보드 안전영역 검증
- **대상 경로**: `/dc/:seed`
- **라우팅 5축**: 문해력=`senior_high`, 채널=`kakao_inapp_recipient`, 모드=`consumer_mobile_webview`, 도메인=`income_yield`, 기기역할=`vip_buyer_kakao_inapp`
- **일시 상태(Transient)**: 관계=`vip_kakao_recipient` / 제약="카카오톡 인앱 웹뷰(375x660)로 받은 블라인드 딜카드를 첫 화면에서 파악하고 상세 제안서(IM)를 요청" / 노출=`kakao_bubble_clicked`
- **관측 차원 (11개)**: `G01_visual_acuity_font_need`=0.90, `G02_cognitive_chunk_intolerance`=0.91, `G03_jargon_aversion`=0.92, `G04_motor_precision_constraint`=0.87, `G05_time_scarcity_impatience`=0.93, `G10_mobile_inapp_Viewport_constraint`=0.98, `G11_ai_hallucination_skepticism`=0.92, `G12_reputation_share_sensitivity`=0.94, `CRE02_yield_caprate_rigor`=0.92, `CRE03_statutory_disclosure_strictness`=0.89, `CRE04_vip_etiquette_register_sensitivity`=0.97
- **미관측·비적용 차원 (12개, TC23 `0.5` 대입 금지)**: `G06_error_recovery_anxiety`(`not_observed`), `G07_empty_state_disorientation`(`not_applicable_role`), `G08_nested_chrome_fatigue`(`not_observed`), `G09_preview_causality_need`(`not_applicable_role`), `G13_multi_step_drop_propensity`(`not_observed`), `G14_duplicate_cta_confusion`(`not_observed`), `G15_progressive_option_preference`(`not_observed`), `G16_cross_device_continuity_need`(`not_observed`), `G17_privacy_consent_caution`(`not_observed`), `G18_undo_reversibility_demand`(`not_applicable_role`), `CRE01_blind_lot_leak_paranoia`(`not_applicable_role`), `CRE05_post_deal_link_revocation_urgency`(`not_applicable_role`)
- **핵심(Core) 어트랙터 (`ATT-BRK09-CORE`)**: 카톡 인앱 첫 화면에서 매물 핵심·가격대 즉시 파악 및 키보드 가림 없는 IM 요청
  1. 카톡 채팅방에서 딜카드 링크를 터치해 375x660 인앱 웹뷰로 연다
  2. 상단 외부 브라우저 열기 안내 배너가 차분하게 제공된다
  3. 스크롤(scrollY=0) 없이 첫 화면에서 권역·용도·제목·가격대가 한눈에 읽힌다
  4. 60대 자산가님 같은 노골적 호명(Rule 1 위반) 없이 절제된 VIP 브리핑 문체로 신뢰를 준다
  5. 담당 공인중개사 법정 표시사항과 전화하기·상세 제안서(IM) 요청 버튼이 명확하다
  6. IM 요청 모달에서 이름 입력 시 가상 키보드(375x400)가 올라오면 하단 고정 바가 자동 은닉된다
  7. 가림 없이 연락처를 남기고 IM 열람을 요청한다
- **이탈경계(Boundary) 어트랙터 (`ATT-BRK09-BOUNDARY`)**: 카톡 인앱에서 제목 잘림·로그인 벽·가상 키보드 입력칸 가림으로 즉시 닫기
  1. 링크를 열자마자 회원가입/로그인 창이 가로막는다
  2. 375x660 첫 화면에 장식 이미지만 크고 매물 제목·가격이 아래로 잘려 안 보인다
  3. 부자 고객님 맞춤 같은 민망한 타깃 호명 문구가 적혀 있다
  4. 상세 제안서 요청을 눌러 입력칸을 터치하자 하단 고정 CTA 바가 키보드 위 입력칸을 덮어버린다
  5. 외부 브라우저로 여는 방법도 없다
  6. 답답함을 느끼고 카톡 인앱 창을 닫는다
  7. 중개인에게도 별도 연락을 하지 않는다
- **반증 조건(Falsification)**: 375x660 scrollY=0에서 제목 미노출, 로그인 벽 감지, 또는 375x400 키보드 포커스 시 sticky CTA 미은닉이면 과락

### BRK-UX-10: 서정민 상무 (54세 · 법인 사옥 매수 검토 · 카톡 인앱 모바일 IM 수신)
- **아키타입**: 승인된 /im-lite/[buildingId] 모바일 IM을 카톡에서 검토하는 법인 의사결정자, 데이터 정직성·문의 시트 검증
- **대상 경로**: `/im-lite/:seed`
- **라우팅 5축**: 문해력=`expert`, 채널=`kakao_inapp_recipient`, 모드=`consumer_mobile_webview`, 도메인=`owner_occupied_hq`, 기기역할=`vip_buyer_kakao_inapp`
- **일시 상태(Transient)**: 관계=`approved_im_viewer` / 제약="이동 중 카톡 인앱(375x660)에서 승인받은 모바일 IM의 입지·제원·임대현황을 검토하고 간편 문의 실행" / 노출=`approved_im_link_opened`
- **관측 차원 (9개)**: `G02_cognitive_chunk_intolerance`=0.80, `G03_jargon_aversion`=0.82, `G05_time_scarcity_impatience`=0.91, `G10_mobile_inapp_Viewport_constraint`=0.96, `G11_ai_hallucination_skepticism`=0.96, `G12_reputation_share_sensitivity`=0.95, `CRE02_yield_caprate_rigor`=0.97, `CRE03_statutory_disclosure_strictness`=0.93, `CRE04_vip_etiquette_register_sensitivity`=0.95
- **미관측·비적용 차원 (14개, TC23 `0.5` 대입 금지)**: `G01_visual_acuity_font_need`(`not_observed`), `G04_motor_precision_constraint`(`not_observed`), `G06_error_recovery_anxiety`(`not_observed`), `G07_empty_state_disorientation`(`not_applicable_role`), `G08_nested_chrome_fatigue`(`not_observed`), `G09_preview_causality_need`(`not_applicable_role`), `G13_multi_step_drop_propensity`(`not_observed`), `G14_duplicate_cta_confusion`(`not_observed`), `G15_progressive_option_preference`(`not_observed`), `G16_cross_device_continuity_need`(`not_observed`), `G17_privacy_consent_caution`(`not_observed`), `G18_undo_reversibility_demand`(`not_applicable_role`), `CRE01_blind_lot_leak_paranoia`(`not_applicable_role`), `CRE05_post_deal_link_revocation_urgency`(`not_applicable_role`)
- **핵심(Core) 어트랙터 (`ATT-BRK10-CORE`)**: 공적장부 기반 정직한 제원·임대현황 열람 및 인앱 안전영역 간편 문의
  1. 승인받은 모바일 IM 링크를 카톡 인앱(375x660)으로 연다
  2. 외부 브라우저 전환 안내와 매물 표지·핵심 제원이 가로 넘침 없이 깔끔히 표시된다
  3. NaN/undefined/회피 문구 없이 건축물대장·토지·임대 데이터가 정직하게 제시된다
  4. 중개사무소 법정 표시사항이 명확히 기재되어 신뢰를 형성한다
  5. 깨진 이미지 없이 지도·차트·섹션이 렌더링된다
  6. 간편 문의 시트에서 입력칸 포커스 시 하단 FAB가 자동 은닉되어 시야를 가리지 않는다
  7. 현장 투어 일정을 문의한다
- **이탈경계(Boundary) 어트랙터 (`ATT-BRK10-BOUNDARY`)**: 깨진 이미지·NaN 독성 토큰·문의 시트 키보드 가림으로 검토 중단
  1. 모바일 화면에서 표나 이미지가 우측으로 잘려 가로 스크롤이 생긴다
  2. 본문에 undefined, NaN, 확인 불가 같은 독성/회피 토큰이 노출된다
  3. 지도나 매물 사진이 깨진 아이콘으로 뜬다
  4. 중개사 등록번호나 상호가 누락되어 출처가 불분명하다
  5. 간편 문의를 열었더니 하단 플로팅 버튼이 입력창을 가린다
  6. 자료의 신뢰성이 낮다고 판단해 대표이사 보고에서 제외한다
  7. 창을 닫고 이탈한다
- **반증 조건(Falsification)**: 375x660 모바일 IM에서 brokenImgCount > 0, poisonTokenCount > 0, 또는 FAB 키보드 미은닉 시 과락

