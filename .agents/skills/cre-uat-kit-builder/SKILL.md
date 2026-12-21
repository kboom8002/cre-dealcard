---
name: cre-uat-kit-builder
description: >-
  신규 테스터·10인 파일럿 UAT를 위한 실화면 캡처 내장형 단일 HTML 안내·소개 가이드를
  라이브 브라우저 호스트 검증 캡처, sharp 최소 마스킹, base64 1회 내장 경량화,
  비PII·무균실 정규식 스캔까지 일관되게 제작할 때 사용합니다.
---

# 단일 파일 탑재용 UAT·온보딩 HTML 제작 워크플로우

## Step 1: Playwright 2× Retina 실화면 캡처 (읽기 전용 안전망)
1. 발표·UAT 가이드는 **Playwright `deviceScaleFactor: 2`**로 데스크톱 `1440×860 @2x`(`2880×1720`), 모바일 `390×844 @2x`(`780×1688`)를 네이티브 촬영한다(내장 브라우저 `1024px` 축소 캡처 금지).
2. 인증이 필요한 경우 공식 세션(`auth/callback` `token_hash` 또는 전용 테스트 계정)으로 진입하되, 로그인 직후 `page.route('**/api/**', ...)`로 `POST/PUT/PATCH/DELETE`를 전면 차단해 실DB 무변경을 보장한다.
3. 고객 수신 화면(모바일 딜카드 등)은 비로그인 시크릿 컨텍스트에서 촬영하고, 중개사 전용 툴바는 표시하지 않는다.

## Step 2: 무흔적 DOM 익명화 & 무손실 WebP 인코딩
1. `sharp` 회색 블러 패치 대신 촬영 직전 **DOM 텍스트 치환**(`이상은`→`대표`, `차상혁`→`OOO`, 전화·등록번호 마스킹, `[GT-UAT-*]` 제거, 실사진 아바타→이니셜 모노그램)으로 가독성 100% 유지.
2. 한글 UI·배지 색 번짐 방지를 위해 **손실 JPEG(`mozjpeg`) 대신 무손실 WebP(`webp({ lossless: true })`)**로 저장한다.
3. 모든 캡처를 `read_file`로 직접 육안 검수해 오류 배너(`확인 불가`), 툴바 누출, 크롭 잘림이 없는지 확인한다.

## Step 3: 하이브리드 + 단일 파일 HTML 조립 & Lightbox v2 (Rule 86·87·100)
1. 웹 탑재본(`public/uat/*.html`)은 `./assets/<kit>/*.webp` 외부 자산을 참조해 초고속 로딩(`~40 KB`)을 확보하고, 오프라인 공유용 `docs/<kit>/*-standalone.html`은 WebP base64 1회 내장으로 동반 생성한다.
2. 확대 뷰어(Presentation Lightbox v2): `96vw` 풀스테이지, `맞춤 / 150% / 200%` 줌 + 휠 줌 + 드래그 패닝 + `←`/`→` 화면 넘김 + 카운터 + `Esc` 닫기.
3. 3컬럼 데스크톱 2장을 50:50 축소 배치하지 않고, 풀와이드 단일 스테이지(`~1080px`) + 대형 탭 전환으로 글씨 크기를 2배 확보한다.
4. 시니어·모바일 기하: 불투명 상단 고정 바(`#ffffff`), `env(safe-area-inset-top/bottom)`, `word-break: keep-all`, `글자 크게` 토글, `>= 44px` 터치 타깃, `overflow-x: hidden`.
5. 문구 기준: 개발 용어(`v11.5`, `422`, `PPGT`, `SSOT`, `API`, `DOM`, `GT-UAT`, `토큰`, `캐시`) 0건, 현업 일상 한국어만 사용한다.

## Step 4: 자동 화질·위생 검증 (PowerShell 5.1)
1. 모든 WebP 자산의 해상도 게이트(`desktop naturalWidth >= 2400`, `mobile naturalWidth >= 740`, `format === "webp"`)를 자동 단언한다.
2. 본문에 대해 비PII + 무균실 정규식 스캔(`@hanmail\.|@naver\.com|@gmail\.com|010-\d{4}-\d{4}|실명|민감지번|v11\.5|GT-UAT|PPGT|SSOT|\b422\b|\bDOM\b|\bAPI\b|토큰|캐시`)을 통과(`CLEAN`)해야 한다.
3. Playwright로 `1440×900` · `1360×820` · `390×844`(표준/`글자 크게`) 전 구간 넘침 `0px`, 이미지 `broken: 0`, 라이트박스 줌·`←`/`→`·`Esc` 동작을 확인한다.

## Step 5: 산출물 배치 & 선택적 탑재
- 기본 저장 위치는 `docs/uat-*/` (`*.html`, `captures/*.jpg`, `README.md`)로 두고, 사용자 요청이 있을 때만 `public/uat/`에 복사·배포한다.
