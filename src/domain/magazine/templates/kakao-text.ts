/**
 * src/domain/magazine/templates/kakao-text.ts — 광고성 알림톡 본문 (G-05, 시행령 §61 / 카카오 비즈메시지 정책)
 * `(광고)` 접두 + 발신(전송자) + 수신거부 안내를 반드시 포함하고, 본문 길이 한도(1,000자) 이내로 맞춘다.
 * (승인된 템플릿 변수 치환 방식은 B1/notification-service 담당 — 여기서는 최종 본문 텍스트 계약만 제공)
 */
import { decodeEntities, safePersonName, safeTemplateVar, stripTags } from '@/lib/magazine/escape';
import { sanitizeStatutoryField } from '@/lib/legal/broker-statutory-disclosure';
import { buildMobileLead60CharHook, glossStandardReaderCopy } from '../editorial-copy-contract';
import { clip } from './format';
import { MagazineRenderError, type MagazineKakaoRendered } from './types';
import type { MagazineEmailInput } from '../email-template';
import { assertAbsoluteHttpsUrl, toTelHref } from './url-guard';

export const KAKAO_MAX_LENGTH = 1000;

function plain(s: unknown, max: number): string {
  return clip(safeTemplateVar(stripTags(decodeEntities(typeof s === 'string' ? s : '')), { max: max * 2 }), max);
}

/**
 * 뷸렛/요약 블록 전용 줄바꿈 보존 정제기 (공용 safeTemplateVar와 분리해 줄바꿈 손실 방지)
 */
export function sanitizeMultilineKakaoBlock(s: unknown, max: number): string {
  if (typeof s !== 'string') return '';
  const stripped = stripTags(decodeEntities(s))
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
  return clip(stripped, max);
}

function expandKakaoCreTerms(text: string): string {
  return glossStandardReaderCopy(text);
}

function resolveKakaoArrivalPhrase(cadence?: string | null): string {
  const norm = typeof cadence === 'string' ? cadence.trim().toLowerCase() : '';
  if (norm === 'monthly') return '이번 달 매거진이 도착했습니다.';
  if (norm === 'daily') return '오늘의 부동산 브리핑이 도착했습니다.';
  if (norm === 'special' || norm === 'flash') return '부동산 호외 브리핑이 도착했습니다.';
  return '이번 주 매거진이 도착했습니다.';
}

export function renderMagazineKakaoText(input: MagazineEmailInput): MagazineKakaoRendered {
  if (input.isAd !== true) throw new MagazineRenderError('MISSING_AD_FLAG', 'isAd must be true');
  const broker = safeTemplateVar(input.brokerName, { max: 40 });
  if (!broker) throw new MagazineRenderError('MISSING_SENDER', '전송자 명칭이 없습니다');

  let viewUrl: string;
  let unsubUrl: string;
  try {
    viewUrl = assertAbsoluteHttpsUrl(input.edition.url, 'edition.url');
    unsubUrl = assertAbsoluteHttpsUrl(input.unsubscribeUrl, 'unsubscribeUrl');
  } catch (e) {
    throw new MagazineRenderError('INVALID_URL', e instanceof Error ? e.message : 'invalid url');
  }

  const who = safePersonName(input.subscriberName);
  const contact = safeTemplateVar(input.brokerContact, { max: 40 });
  const officeName = plain(sanitizeStatutoryField(input.officeName, 'officeName'), 40);
  const officeAddress = plain(sanitizeStatutoryField(input.senderAddress, 'address'), 60);
  const repName = plain(sanitizeStatutoryField(input.representativeName, 'name'), 30);
  const regNo = plain(sanitizeStatutoryField(input.officeRegNumber, 'regNo'), 30);
  const senderEmail = plain(input.senderEmail, 50);
  const title = plain(input.edition.title, 50);

  // 고정부(헤더+링크+법정표기 푸터)를 먼저 만들고, 남는 길이만큼 요약 본문을 넣는다
  const arrivalPhrase = resolveKakaoArrivalPhrase(input.edition.cadence);
  const head = [`(광고) ${broker}`, who ? `${who}님, ${arrivalPhrase}` : arrivalPhrase, title];
  const tail: string[] = [`▶ 매거진 보기: ${viewUrl}`];
  if (contact && toTelHref(contact)) tail.push(`▶ 전화 상담: ${contact}`);
  const statutoryParts = [
    officeName && officeName !== broker ? `상호 ${officeName}` : '',
    repName ? `대표 ${repName}` : '',
    officeAddress ? `소재지 ${officeAddress}` : '',
    regNo ? `등록번호 ${regNo}` : '',
    senderEmail || '',
  ].filter(Boolean);
  tail.push('', `발신: ${broker}${contact ? ` (${contact})` : ''}`);
  if (statutoryParts.length > 0) {
    tail.push(statutoryParts.join(' · '));
  }
  tail.push('수신 동의하신 분께 발송됩니다.', `수신거부: ${unsubUrl}`);

  const fixedLen = [...head, '', ...tail].join('\n').length + 2; // 요약 앞뒤 개행 여유
  const room = Math.max(0, Math.min(160, KAKAO_MAX_LENGTH - fixedLen - 10));
  const rawHeadline = typeof input.edition.headline === 'string' ? expandKakaoCreTerms(input.edition.headline) : input.edition.headline;
  const candidateSummary =
    typeof rawHeadline === 'string' && rawHeadline.length > room && room >= 24 && !rawHeadline.includes('\n')
      ? buildMobileLead60CharHook({
          headline: title,
          briefing: rawHeadline,
          maxChars: Math.min(58, room),
        })
      : rawHeadline;
  const summary =
    room >= 20
      ? typeof candidateSummary === 'string' && candidateSummary.includes('\n')
        ? sanitizeMultilineKakaoBlock(candidateSummary, room)
        : plain(candidateSummary, room)
      : '';

  const text = [...head, ...(summary ? ['', summary] : []), '', ...tail].join('\n');
  if (text.length > KAKAO_MAX_LENGTH) {
    // URL이 비정상적으로 길어 한도를 넘으면 잘라서 링크를 깨뜨리는 대신 발송 거부
    throw new MagazineRenderError('INVALID_URL', '알림톡 본문이 길이 한도를 초과합니다(링크가 너무 깁니다)');
  }

  return {
    text,
    hasUnsubscribeLink: text.includes(unsubUrl),
    hasAdLabel: text.startsWith('(광고)'),
  };
}
