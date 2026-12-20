# 10인 UAT 첫 만남 안내 가이드 (`docs/uat-10`)

처음 **credeal.net**을 접하는 10인 파일럿 테스터(상업용 부동산 중개인)에게 **카톡·이메일 첨부 또는 웹 링크 탑재**로 바로 전달할 수 있는 최소한·고전달력 소개 및 활용 안내 패키지입니다.

## 폴더 구성

| 파일 | 용도 |
| :--- | :--- |
| `credeal-uat10-intro-guide.html` | **단일 파일 탑재용 HTML** (실화면 캡처 7종 base64 내장, 외부 이미지 의존성 0개, 로컬 더블클릭·카톡·이메일·웹 탑재 모두 지원) |
| `captures/01-home-desktop.jpg` ~ `07-mobile-home.jpg` | `https://www.credeal.net` 실제 화면 캡처 원본(JPEG 최적화, 개인 성명 마스킹 완료) |
| `README.md` | 이 문서 (전달·탑재 안내) |

## 바로 열어 보기

- 탐색기에서 `docs/uat-10/credeal-uat10-intro-guide.html`을 더블클릭하면 인터넷 없이도 7장 캡처와 확대 보기(라이트박스), `글자 크게` 전환, 4단계 첫 체험 체크리스트, `[카톡 전달용 요약 복사]`가 모두 동작합니다.

## 서비스(`credeal.net/uat/...`)에 탑재할 때 (PowerShell 5.1)

탑재 배포가 필요할 때 아래 명령으로 `public/uat/`에 복사한 뒤 기존 릴리즈 절차로 배포하면 `https://www.credeal.net/uat/credeal-uat10-intro-guide.html` 주소로 바로 열립니다. (웹 탑재 시 `[바로 의견 보내기]`도 `/api/telemetry/client-event`로 자동 연동됩니다.)

```powershell
Copy-Item "docs/uat-10/credeal-uat10-intro-guide.html" "public/uat/credeal-uat10-intro-guide.html" -Force
```

## 반영된 보안·UX 기준
- **비PII · 블라인드 마스킹**: 텍스트 및 캡처 내 실명(`대표`, `OOO` 대체), 개인 이메일, 전화번호, 민감 지번 노출 0건
- **상용 무균실 문체**: 개발 용어(`v11.5`, `422`, `PPGT`, `SSOT`, `API`, `DOM`, `GT-UAT`, `토큰`, `캐시`) 0건
- **시니어 모바일 대응**: 불투명 상단 고정 바, `safe-area-inset`, `word-break: keep-all`, `글자 크게`(`19.5px`) 토글, 44px 이상 터치 영역
