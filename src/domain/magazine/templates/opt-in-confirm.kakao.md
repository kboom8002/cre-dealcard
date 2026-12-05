# 카카오 알림톡 템플릿 — 매거진 구독 수신 확인 (Double Opt-in)

- **templateCode**: `TPL_MAGAZINE_OPTIN_CONFIRM`
- **version**: `v1-draft`
- **messageClass**: `alimtalk_doi` (정보성 알림톡 — 본인 신청 직후 수신 확인용, `(광고)` 표기 금지)
- **심사 이력**: 승인 대기 (`SOLAPI_DOI_TEMPLATE_ID` 환경변수에 승인 코드 주입 시 자동 개통)

## 템플릿 본문 (카카오 심사 제출 원문)

```text
[#{brokerName}] 부동산 소식지 수신 확인 안내

안녕하세요#{subscriberSuffix}, 방금 신청하신 #{brokerName} 소식지 구독의 본인 확인 절차입니다.

본인이 직접 신청하신 경우 아래 확인 링크를 눌러 구독을 완료해 주세요(유효기간 #{ttlDays}일).
▶ 구독 확인하기: #{confirmUrl}

※ 본인이 신청하지 않으셨다면 링크를 누르지 마시고 이 메시지를 무시해 주세요. 확인 전에는 소식지가 발송되지 않습니다.
문의: #{brokerContact}
```

## 불변 규칙
1. 정보성 본인 확인 메시지이므로 `(광고)` 접두어 및 매물 홍보 문구를 절대 포함하지 않는다.
2. `#{confirmUrl}`은 반드시 `https://` 절대 경로여야 한다.
