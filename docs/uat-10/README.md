# 10인 UAT 첫 만남 안내 가이드 (`docs/uat-10`)

처음 **credeal.net**을 접하는 10인 파일럿 테스터(상업용 부동산 중개인)에게 **카톡·이메일 첨부 또는 웹 링크 탑재**로 바로 전달할 수 있는 인지과학적·고심미성 단일 HTML 안내 패키지입니다.

## 폴더 구성

| 파일 | 용도 |
| :--- | :--- |
| `credeal-uat10-intro-guide.html` | **단일 파일 탑재용 HTML** (웜 아이보리·브래스 에디토리얼 디자인, 5대 공간 인터랙티브 탭, 예시 매물 메모 복사, 6단계 체험 미션 `M1~M6` 마이크로 평가, 산출물 4대 체크리스트, 실화면 캡처 7종 base64 1회 내장) |
| `captures/01-home-desktop.jpg` ~ `07-mobile-home.jpg` | `https://www.credeal.net` 실제 화면 캡처 원본(JPEG 최적화, 개인 성명 마스킹 완료) |
| `README.md` | 이 문서 (전달·탑재 안내) |

## 주요 개선 포인트 (v2)
- **에디토리얼 브랜드 통일**: 크리딜 정본 발표자료와 같은 웜 아이보리(`#FAF9F5`)·네이비(`#0F172A`)·브래스 골드(`#B4842D`) 팔레트와 `word-break: keep-all` 가독성 기준 적용
- **인지 부하 감소**: 긴 세로 스크롤 벽 대신 **5대 공간 인터랙티브 탭 스위처**(`전체 펼쳐보기` 토글 병행) 도입
- **실매물 없는 테스터 배려**: 가상 예시 매물 메모 **1클릭 복사** 카드 내장
- **6단계 체험 미션(`M1~M6`, 약 12분)**: 홈·딜카드·제안서(IM)·산출물 3종(단축 링크/PDF/PPTX)·부동산뉴스·시장동향·고객 소통 각 단계별 1탭 평가(`편해요` / `헷갈려요` / `오류·불편`) + 1줄 메모 자동 합산 복사

## 서비스 탑재 (`public/uat/`)

`public/uat/credeal-uat10-intro-guide.html`에 미러 복사되어 배포 후 `https://www.credeal.net/uat/credeal-uat10-intro-guide.html`에서 열리며, 웹 탑재 환경에서는 `[바로 의견 보내기]`도 `/api/telemetry/client-event`로 연동됩니다.

```powershell
Copy-Item "docs/uat-10/credeal-uat10-intro-guide.html" "public/uat/credeal-uat10-intro-guide.html" -Force
```

## 반영된 보안·UX 기준
- **비PII · 블라인드 마스킹**: 텍스트 및 캡처 내 실명(`대표`, `OOO` 대체), 개인 이메일, 전화번호, 민감 지번 노출 0건
- **상용 무균실 문체**: 개발 용어(`v11.5`, `422`, `PPGT`, `SSOT`, `API`, `DOM`, `GT-UAT`, `토큰`, `캐시`) 0건
- **시니어 모바일 대응**: 불투명 `#FFFFFF` 상단 고정 바, `env(safe-area-inset-top/bottom)`, `글자 크게`(`16px → 19.5px`) 토글, 44px 이상 터치 영역
