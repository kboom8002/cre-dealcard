/**
 * src/lib/magazine/pii-mask.ts — 클라이언트·서버 공용 순수 PII 마스킹 유틸리티 (node:crypto 비의존)
 */

/**
 * 공개용 주소 마스킹 — 동(洞)/읍/면/리 단위까지만 남기고 지번·번지·호수 제거.
 *  '서울 강남구 역삼동 123-45'        → '서울 강남구 역삼동'
 *  '서울특별시 성동구 성수동2가 273-1 3층' → '서울특별시 성동구 성수동2가'
 *  '경기 성남시 분당구 판교역로 235'    → '경기 성남시 분당구 판교역로' (도로명은 번호 제거)
 * 동/읍/면/리/가/로/길 토큰 이후를 잘라낸다. 인식 불가 시 숫자 포함 토큰을 제거한다.
 */
export function maskAddress(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const s = raw.replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const tokens = s.split(' ');
  const out: string[] = [];
  for (const t of tokens) {
    // 지번/번지/호수/층 토큰이면 중단
    if (/^\d+(-\d+)?(번지|번|호|층)?$/.test(t) || /^B?\d+층$/.test(t)) break;
    out.push(t);
    // 법정동/읍/면/리/도로명 토큰으로 끝나면 이후(번지)는 잘라냄
    if (/(동|읍|면|리|가|로|길)(\d+가)?$/.test(t) || /\d+가$/.test(t)) {
      // 다음 토큰이 번지(숫자)이면 loop에서 break
      continue;
    }
  }
  // 번지가 토큰 안에 붙어있는 경우('역삼동123-45') 제거
  return out.join(' ').replace(/\s*\d+(-\d+)?(번지)?\s*$/, '').trim();
}
