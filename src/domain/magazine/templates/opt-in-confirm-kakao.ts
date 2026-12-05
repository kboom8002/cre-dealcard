/**
 * src/domain/magazine/templates/opt-in-confirm-kakao.ts
 * 카카오 단독 구독자용 정보성 알림톡(Double Opt-in 확인) 렌더러 (WP-P0-2).
 *
 * - 정보성 본인 확인 메시지이므로 `(광고)` 표기를 절대 포함하지 않는다.
 * - `confirmUrl` 은 반드시 `https://` 절대 URL 이어야 한다.
 */
import { safePersonName, safeTemplateVar } from '@/lib/magazine/escape';
import { KAKAO_MAX_LENGTH } from './kakao-text';
import { MagazineRenderError } from './types';
import { assertAbsoluteHttpsUrl } from './url-guard';

export interface OptInConfirmKakaoInput {
  brokerName?: string | null;
  brokerContact?: string | null;
  subscriberName?: string | null;
  confirmUrl: string;
  ttlDays?: number;
}

export interface OptInConfirmKakaoRendered {
  text: string;
  variables: Record<string, string>;
}

export function renderOptInConfirmKakaoText(input: OptInConfirmKakaoInput): OptInConfirmKakaoRendered {
  let validUrl: string;
  try {
    validUrl = assertAbsoluteHttpsUrl(input.confirmUrl, 'confirmUrl');
  } catch (e) {
    throw new MagazineRenderError('INVALID_URL', e instanceof Error ? e.message : 'invalid confirmUrl');
  }

  const brokerName = safeTemplateVar(input.brokerName, { max: 40 }) || 'CRE 매거진';
  const who = safePersonName(input.subscriberName);
  const subscriberSuffix = who ? ` ${who}님` : '';
  const brokerContact = safeTemplateVar(input.brokerContact, { max: 60 }) || brokerName;
  const ttlDays = String(Math.max(1, Math.min(30, Math.trunc(input.ttlDays ?? 7))));

  const text = [
    `[${brokerName}] 부동산 소식지 수신 확인 안내`,
    '',
    `안녕하세요${subscriberSuffix}, 방금 신청하신 ${brokerName} 소식지 구독의 본인 확인 절차입니다.`,
    '',
    `본인이 직접 신청하신 경우 아래 확인 링크를 눌러 구독을 완료해 주세요(유효기간 ${ttlDays}일).`,
    `▶ 구독 확인하기: ${validUrl}`,
    '',
    '※ 본인이 신청하지 않으셨다면 링크를 누르지 마시고 이 메시지를 무시해 주세요. 확인 전에는 소식지가 발송되지 않습니다.',
    `문의: ${brokerContact}`,
  ].join('\n');

  if (text.length > KAKAO_MAX_LENGTH) {
    throw new MagazineRenderError('INVALID_URL', '구독 확인 알림톡 본문이 길이 한도를 초과합니다');
  }

  return {
    text,
    variables: {
      '#{brokerName}': brokerName,
      '#{subscriberSuffix}': subscriberSuffix,
      '#{ttlDays}': ttlDays,
      '#{confirmUrl}': validUrl,
      '#{brokerContact}': brokerContact,
    },
  };
}
