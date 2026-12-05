/**
 * @module send-providers
 * @description 매거진 발송 provider 어댑터 (P0-04 / G-03).
 *
 * - 공유 `email-service.sendMagazineEmail` 은 (1) 키가 없으면 STUB이 `true`를 반환하고
 *   (2) 자체 템플릿을 다시 렌더해서 sendGate가 검증한 본문·List-Unsubscribe 헤더를 실을 수 없다.
 *   → 이메일은 Resend SDK를 직접 호출한다(공유 파일은 수정하지 않는다).
 * - 알림톡은 기존 `sendKakaoAlimtalk`을 그대로 쓰되, **키 존재를 호출 전에 검사**한다(STUB true 방지).
 *
 * 이 모듈의 함수는 sendGate 안에서만 호출한다. 키가 없으면 호출하지 말고 `NO_PROVIDER`로 차단할 것.
 */
import crypto from 'node:crypto';
import { Resend } from 'resend';
import { sendKakaoAlimtalk } from '@/lib/notification/notification-service';
import { createModuleLogger } from '@/lib/logger';
import type { KakaoMessageClass } from './templates/kakao-template-codes';

const log = createModuleLogger('magazine-send-providers');
const SOLAPI_SEND_MANY_URL = 'https://api.solapi.com/messages/v4/send-many';

export type KakaoAdMode = 'friendtalk' | 'lms' | 'alimtalk_approved';

export function getMagazineKakaoAdMode(): KakaoAdMode {
  const raw = (process.env.MAGAZINE_KAKAO_AD_MODE ?? '').trim().toLowerCase();
  if (raw === 'lms') return 'lms';
  if (raw === 'alimtalk_approved') return 'alimtalk_approved';
  return 'friendtalk';
}

export function hasKakaoDoiTemplate(): boolean {
  return Boolean(process.env.SOLAPI_DOI_TEMPLATE_ID?.trim());
}

/** 이메일 provider(Resend) 키 존재 여부. 런타임 조회. */
export function hasEmailProvider(): boolean {
  return !!process.env.RESEND_API_KEY;
}

/**
 * 알림톡 provider(Solapi) 키 존재 여부.
 * notification-service는 API 키/시크릿만 있으면 발송을 시도하므로, 발신번호·pfId까지 모두 요구한다.
 */
export function hasKakaoProvider(): boolean {
  return !!(
    process.env.SOLAPI_API_KEY &&
    process.env.SOLAPI_API_SECRET &&
    process.env.SOLAPI_SENDER_PHONE &&
    process.env.SOLAPI_PFID
  );
}

export interface EmailSendInput {
  to: string;
  subject: string;
  html: string;
  text?: string;
  headers?: Record<string, string>;
  idempotencyKey?: string;
  senderName?: string | null;
  fromName?: string | null;
}

export interface ProviderResult {
  ok: boolean;
  messageId?: string | null;
  error?: string;
}

export function formatMagazineFromHeader(rawFrom: string | undefined, senderName?: string | null): string {
  const base = (rawFrom ?? '').trim() || 'CRE 매거진 <magazine@credeal.net>';
  const cleanSender = typeof senderName === 'string' ? senderName.replace(/["<>]/g, '').trim() : '';
  if (!cleanSender) return base;
  const addrMatch = base.match(/<([^>]+)>/);
  const addr = addrMatch ? addrMatch[1].trim() : base;
  return `"${cleanSender} 매거진" <${addr}>`;
}

export const PROVIDER_429_MAX_RETRIES = 2;
export const PROVIDER_429_BASE_DELAY_MS = 350;

export function isResendRateLimitError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    if (rec.statusCode === 429 || rec.status === 429) return true;
    const name = String(rec.name ?? '');
    const msg = String(rec.message ?? '');
    return /(?:^|\D)429(?:\D|$)|rate[_\s-]*limit|too\s+many\s+requests/i.test(`${name} ${msg}`);
  }
  return /(?:^|\D)429(?:\D|$)|rate[_\s-]*limit|too\s+many\s+requests/i.test(String(err));
}

export async function sendEmailProvider(
  input: EmailSendInput,
  opts?: { maxRetries?: number; retryBaseDelayMs?: number },
): Promise<ProviderResult> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, error: 'NO_PROVIDER: RESEND_API_KEY missing' };

  const maxRetries = opts?.maxRetries ?? PROVIDER_429_MAX_RETRIES;
  const baseDelayMs = opts?.retryBaseDelayMs ?? PROVIDER_429_BASE_DELAY_MS;
  const resend = new Resend(key);
  const from = formatMagazineFromHeader(process.env.EMAIL_FROM, input.senderName ?? input.fromName);
  const mergedHeaders: Record<string, string> = {
    ...(input.headers ?? {}),
    ...(input.idempotencyKey ? { 'Idempotency-Key': input.idempotencyKey } : {}),
  };
  const hasHeaders = Object.keys(mergedHeaders).length > 0;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const { data, error } = await resend.emails.send({
        from,
        to: input.to,
        subject: input.subject,
        html: input.html,
        ...(input.text ? { text: input.text } : {}),
        ...(hasHeaders ? { headers: mergedHeaders } : {}),
      });
      if (error) {
        if (attempt < maxRetries && isResendRateLimitError(error)) {
          const rawWaitMs = baseDelayMs * Math.pow(2, attempt);
          const waitMs =
            process.env.NODE_ENV === 'test'
              ? rawWaitMs
              : Math.round(rawWaitMs * (0.7 + Math.random() * 0.6));
          log.warn('Resend 429 rate-limit encountered, backing off before retry', {
            attempt: attempt + 1,
            waitMs,
            message: error.message,
          });
          if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
          continue;
        }
        log.error('Resend error sending magazine email', { message: error.message });
        return { ok: false, error: error.message };
      }
      return { ok: true, messageId: data?.id ?? null };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (attempt < maxRetries && isResendRateLimitError(e)) {
        const rawWaitMs = baseDelayMs * Math.pow(2, attempt);
        const waitMs =
          process.env.NODE_ENV === 'test'
            ? rawWaitMs
            : Math.round(rawWaitMs * (0.7 + Math.random() * 0.6));
        log.warn('Resend 429 exception encountered, backing off before retry', {
          attempt: attempt + 1,
          waitMs,
          message,
        });
        if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
        continue;
      }
      log.error('Unexpected error sending magazine email', { message });
      return { ok: false, error: message };
    }
  }

  return { ok: false, error: 'Resend rate-limit retries exhausted' };
}

export interface KakaoSendInput {
  phone: string;
  templateId: string;
  variables: Record<string, string>;
  /** 템플릿 매핑이 없는 templateId는 최종 본문 텍스트를 그대로 사용한다 */
  text: string;
}

export interface SolapiV4BuildInput {
  messageClass: KakaoMessageClass;
  to: string;
  from: string;
  pfId: string;
  templateId?: string;
  text: string;
  subject?: string;
  variables?: Record<string, string>;
  disableSms?: boolean;
}

function cleanSolapiPhone(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.startsWith('82') && digits.length >= 11) {
    return `0${digits.slice(2)}`;
  }
  return digits;
}

export function buildSolapiV4AuthHeader(
  apiKey: string,
  apiSecret: string,
  now: Date = new Date(),
  saltOverride?: string,
): string {
  const dateIso = now.toISOString();
  const salt = saltOverride ?? crypto.randomBytes(16).toString('hex');
  const signature = crypto
    .createHmac('sha256', apiSecret)
    .update(`${dateIso}${salt}`, 'utf8')
    .digest('hex');
  return `HMAC-SHA256 apiKey=${apiKey}, date=${dateIso}, salt=${salt}, signature=${signature}`;
}

export function buildSolapiV4RequestBody(input: SolapiV4BuildInput): {
  messages: Array<Record<string, unknown>>;
} {
  const to = cleanSolapiPhone(input.to);
  const from = cleanSolapiPhone(input.from);

  if (input.messageClass === 'lms_ad') {
    return {
      messages: [
        {
          to,
          from,
          type: 'LMS',
          subject: input.subject || '(광고) 부동산 매거진 안내',
          text: input.text,
        },
      ],
    };
  }

  if (input.messageClass === 'friendtalk_ad') {
    return {
      messages: [
        {
          to,
          from,
          type: 'CTA',
          text: input.text,
          kakaoOptions: {
            pfId: input.pfId,
            adFlag: true,
            disableSms: input.disableSms ?? true,
          },
        },
      ],
    };
  }

  // alimtalk_doi (정보성 알림톡 또는 사전 승인된 알림톡)
  return {
    messages: [
      {
        to,
        from,
        type: 'ATA',
        text: input.text,
        kakaoOptions: {
          pfId: input.pfId,
          templateId: input.templateId ?? '',
          disableSms: input.disableSms ?? false,
          ...(input.variables && Object.keys(input.variables).length > 0
            ? { variables: input.variables }
            : {}),
        },
      },
    ],
  };
}

export async function sendSolapiV4Message(
  input: Omit<SolapiV4BuildInput, 'from' | 'pfId'> & { from?: string; pfId?: string },
  opts?: { fetchImpl?: typeof fetch },
): Promise<ProviderResult> {
  if (!hasKakaoProvider()) return { ok: false, error: 'NO_PROVIDER: SOLAPI keys missing' };
  const apiKey = process.env.SOLAPI_API_KEY!.trim();
  const apiSecret = process.env.SOLAPI_API_SECRET!.trim();
  const senderPhone = (input.from ?? process.env.SOLAPI_SENDER_PHONE ?? '').trim();
  const pfId = (input.pfId ?? process.env.SOLAPI_PFID ?? '').trim();

  if (input.messageClass === 'alimtalk_doi' && !input.templateId?.trim()) {
    return { ok: false, error: 'NO_PROVIDER: SOLAPI templateId missing for ATA' };
  }

  const body = buildSolapiV4RequestBody({
    ...input,
    from: senderPhone,
    pfId,
  });
  const authHeader = buildSolapiV4AuthHeader(apiKey, apiSecret);
  const fetchFn = opts?.fetchImpl ?? globalThis.fetch;

  try {
    const res = await fetchFn(SOLAPI_SEND_MANY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader,
      },
      body: JSON.stringify(body),
    });

    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const errMsg = String(json.errorMessage ?? json.message ?? `HTTP ${res.status}`);
      log.error('Solapi v4 HTTP error', { status: res.status, message: errMsg });
      return { ok: false, error: errMsg };
    }

    const groupInfo =
      json.groupInfo && typeof json.groupInfo === 'object'
        ? (json.groupInfo as Record<string, unknown>)
        : null;
    const messageId =
      typeof groupInfo?.groupId === 'string'
        ? groupInfo.groupId
        : typeof json.groupId === 'string'
          ? json.groupId
          : null;
    return { ok: true, messageId };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    log.error('Solapi v4 send exception', { message });
    return { ok: false, error: message };
  }
}

export async function sendKakaoProvider(input: KakaoSendInput): Promise<ProviderResult> {
  if (!hasKakaoProvider()) return { ok: false, error: 'NO_PROVIDER: SOLAPI keys missing' };
  if (process.env.MAGAZINE_SOLAPI_USE_LEGACY_SERVICE === 'true') {
    try {
      const ok = await sendKakaoAlimtalk({
        recipientPhone: input.phone,
        templateId: input.templateId,
        variables: input.variables,
        fallbackSms: input.text,
      });
      return ok ? { ok: true, messageId: null } : { ok: false, error: 'SOLAPI send returned false' };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  const adMode = getMagazineKakaoAdMode();
  const messageClass: KakaoMessageClass =
    adMode === 'lms'
      ? 'lms_ad'
      : adMode === 'alimtalk_approved'
        ? 'alimtalk_doi'
        : 'friendtalk_ad';

  return sendSolapiV4Message({
    messageClass,
    to: input.phone,
    templateId: input.templateId,
    variables: input.variables,
    text: input.text,
    disableSms: adMode !== 'lms',
  });
}
