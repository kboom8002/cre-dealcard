# 크리딜 10인 사전 체험 안내서 (`docs/uat-10`)

신규 테스터 10인을 위한 **2× Retina 무손실 WebP 하이브리드 + 오프라인 단일 파일** 체험 안내서 패키지입니다.

## 폴더 구성

| 파일 | 용도 |
| :--- | :--- |
| `credeal-uat10-intro-guide.html` | **로컬 초고속 에디션** (`./captures/*.webp` 참조, ~70 KB) |
| `credeal-uat10-intro-guide-standalone.html` | **오프라인 단일 파일 에디션** (모든 2× Retina WebP 1회 내장, ~2.05 MB) |
| `captures/*.webp` | 최신 실서버 **2× Retina (`2880×1720` / `780×1688`) 무손실 WebP** 7종 (무흔적 DOM 익명화 완료) |

## 라이브 접속 주소

- `https://www.credeal.net/uat/credeal-uat10-intro-guide.html`
- HTML 본문: `public/uat/credeal-uat10-intro-guide.html` (`~70 KB`)
- 외부 초고화질 자산: `public/uat/assets/uat-10/*.webp`

## v2 고도화 변경점

- 기존 `1024px JPEG` 캡처를 **2× Retina (`2880×1720` / `780×1688`) 무손실 WebP**로 전면 교체해 확대 시 흐림을 해소했습니다.
- **Presentation Lightbox v2** 적용 (`맞춤 / 150% / 200%` 줌, 휠 확대, 드래그 패닝, `←`/`→` 화면 넘김, `Esc` 닫기).
