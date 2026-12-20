---
name: cre-uat-kit-builder
description: >-
  신규 테스터·10인 파일럿 UAT를 위한 실화면 캡처 내장형 단일 HTML 안내·소개 가이드를
  라이브 브라우저 호스트 검증 캡처, sharp 최소 마스킹, base64 1회 내장 경량화,
  비PII·무균실 정규식 스캔까지 일관되게 제작할 때 사용합니다.
---

# 단일 파일 탑재용 UAT·온보딩 HTML 제작 워크플로우

## Step 1: 라이브 실화면 캡처 (1턴 1화면, 호스트 검증)
1. 기존 유휴 `browser` 서브에이전트(`send_message`) 또는 신규 `browser` 서브에이전트(`Model: "flash"`)를 사용한다.
2. 데스크톱은 `1360×820`, 모바일은 `390×844` · 글자 크기 `표준` 상태로 1턴에 1화면씩 촬영해 각각 고유한 `BROWSER_HOST_FACTS` `latest_screenshot` 경로를 확보한다.
3. `/login`으로 리다이렉트되면 자격 증명을 추측·입력하지 말고 즉시 중단해 사용자 로그인을 요청한다. 데이터 생성·수정·삭제·발송 버튼은 절대 클릭하지 않는다.

## Step 2: 육안 검수 & `sharp` 최소 개인정보 마스킹
1. 모든 캡처를 `read_file`로 직접 확인해 로딩 스피너·깨진 이미지·개발 표기 누출 여부와 개인 성명·이메일·전화·민감 지번 위치를 파악한다.
2. 스크립트 파일은 scratch 디렉터리에 두고, PowerShell에서 `$env:NODE_PATH="c:\Users\User\cre-dealcard\node_modules"`로 `sharp`를 불러온다.
3. 데스크톱 JPEG(`mozjpeg`, `quality: 86`), 모바일 JPEG(`quality: 88`)로 최적화하며, 개인정보가 보이는 영역만 블러 + 배경색 일치 라벨(`대표`, `OOO` 등)로 최소 마스킹한 뒤 마스킹 결과 이미지를 `read_file`로 재확인한다.

## Step 3: 단일 HTML 조립 (Rule 86·87·100 준수)
1. 각 JPEG의 `data:image/jpeg;base64,...` 문자열은 `<img src>`에 **1회만** 삽입한다(`data-full` 중복 금지). 클릭 확대 라이트박스는 `thumb.currentSrc || thumb.src`를 재사용하고 `Esc`·배경 클릭·`44px` 닫기 버튼을 제공한다.
2. 시니어·모바일 기하: 불투명 상단 고정 바(`background: #ffffff`, 반투명 블러 비침 금지), `env(safe-area-inset-top/bottom)`, `word-break: keep-all`, `글자 크게` 토글(`16px` → `19.5px`), `>= 44px` 터치 타깃, `overflow-x: hidden`.
3. 문구 기준: 개발 용어(`v11.5`, `422`, `PPGT`, `SSOT`, `API`, `DOM`, `GT-UAT`, `토큰`, `캐시`) 0건, 현업 일상 한국어만 사용한다.
4. 체크리스트는 `localStorage` 저장, 1분 의견 카드는 `[카톡 전달용 요약 복사]`(`file://` 호환)와 웹 탑재 시 `/api/telemetry/client-event` 전송을 함께 제공한다.

## Step 4: 자동 위생 검증 (PowerShell 5.1)
1. 생성된 HTML의 용량(`< 2 MB` 권장)과 `data:image/jpeg;base64,` 삽입 횟수가 기대 캡처 수와 정확히 일치하는지 확인한다.
2. base64 페이로드와 엔드포인트 URL 문자열을 제거한 본문에 대해 비PII + 무균실 정규식 스캔(`@hanmail\.|@naver\.com|@gmail\.com|010-\d{4}-\d{4}|실명|민감지번|v11\.5|GT-UAT|PPGT|SSOT|\b422\b|\bDOM\b|\bAPI\b|토큰|캐시`)을 통과(`CLEAN`)해야 한다.

## Step 5: 산출물 배치 & 선택적 탑재
- 기본 저장 위치는 `docs/uat-*/` (`*.html`, `captures/*.jpg`, `README.md`)로 두고, 사용자 요청이 있을 때만 `public/uat/`에 복사·배포한다.
