#!/usr/bin/env node
/**
 * scripts/magazine-send-preflight.mjs
 * WP-P0-5: Read-only readiness diagnostic for Newsletter S-0 ~ S-6 canary cutover.
 * Never prints secret values — reports presence, stage classification, and safety guards.
 */

import fs from 'node:fs';
import path from 'node:path';

try {
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
} catch {
  // Ignore .env.local read errors and inspect process.env only
}

const boolEnv = (name, defaultVal = false) => {
  const v = (process.env[name] || '').trim().toLowerCase();
  if (!v) return defaultVal;
  return v === 'true' || v === '1' || v === 'yes';
};

const hasEnv = (name) => Boolean((process.env[name] || '').trim());

const allowlistItems = (process.env.MAGAZINE_SEND_ALLOWLIST || '')
  .split(/[\s,;]+/)
  .map((x) => x.trim())
  .filter(Boolean);

const sendEnabled = boolEnv('MAGAZINE_SEND_ENABLED', false);
const dryRun = boolEnv('MAGAZINE_SEND_DRY_RUN', true);
const autoSend = boolEnv('MAGAZINE_AUTO_SEND_ALLOWED', false);
const dailyCap = Number.parseInt(process.env.MAGAZINE_DAILY_CAP || '200', 10) || 200;
const kakaoAdMode = (process.env.MAGAZINE_KAKAO_AD_MODE || 'friendtalk').trim();

const checks = [
  { id: 'S-0.RESEND_KEY', ok: hasEnv('RESEND_API_KEY'), label: 'RESEND_API_KEY configured' },
  { id: 'S-0.EMAIL_FROM', ok: hasEnv('EMAIL_FROM'), label: 'EMAIL_FROM sender address configured' },
  { id: 'S-0.WEBHOOK_SECRET', ok: hasEnv('RESEND_WEBHOOK_SECRET'), label: 'RESEND_WEBHOOK_SECRET Svix HMAC configured' },
  { id: 'S-0.UNSUB_SECRET', ok: hasEnv('UNSUBSCRIBE_SECRET') || hasEnv('CRON_SECRET'), label: 'Unsubscribe signing secret configured' },
  { id: 'S-0.SID_SECRET', ok: hasEnv('MAGAZINE_SID_SECRET'), label: 'MAGAZINE_SID_SECRET subscriber link signing configured' },
  {
    id: 'S-1.SOLAPI_KEYS',
    ok: hasEnv('SOLAPI_API_KEY') && hasEnv('SOLAPI_API_SECRET') && hasEnv('SOLAPI_SENDER_PHONE') && hasEnv('SOLAPI_PFID'),
    label: 'SOLAPI 4-key bundle (API_KEY/SECRET/SENDER_PHONE/PFID) configured',
  },
  {
    id: 'S-1.SOLAPI_DOI_TPL',
    ok: hasEnv('SOLAPI_DOI_TEMPLATE_ID'),
    label: 'SOLAPI_DOI_TEMPLATE_ID (Kakao-only Double Opt-in template) configured',
  },
];

let stage = 'S-0 (Send Disabled — Web Publish & 1:1 VIP Kakao Copy Only)';
if (sendEnabled && dryRun) {
  stage = 'S-3 (Dry-Run Ledger Verification — sent=0, status=dry_run)';
} else if (sendEnabled && !dryRun && allowlistItems.length > 0) {
  stage = `S-4 (Allowlist Canary — ${allowlistItems.length} allowlisted target(s), cap=${dailyCap})`;
} else if (sendEnabled && !dryRun && allowlistItems.length === 0 && !autoSend) {
  stage = `S-5 (Manual Broker Pilot — cap=${dailyCap}, autoSend=false)`;
} else if (sendEnabled && !dryRun && autoSend) {
  stage = `S-6 (Full Production — cap=${dailyCap}, autoSend=true)`;
}

console.log('=== CRE Magazine Send Cutover Preflight (WP-P0-5) ===');
console.log(`Active Stage      : ${stage}`);
console.log(`Kill Switch       : MAGAZINE_SEND_ENABLED=${sendEnabled}`);
console.log(`Dry-Run Guard     : MAGAZINE_SEND_DRY_RUN=${dryRun}`);
console.log(`Allowlist Entries : ${allowlistItems.length}`);
console.log(`Daily Cap         : ${dailyCap}`);
console.log(`Kakao Ad Mode     : ${kakaoAdMode}`);
console.log('-----------------------------------------------------');
for (const c of checks) {
  console.log(`[${c.ok ? 'PASS' : 'HOLD'}] ${c.id.padEnd(20)} ${c.label}`);
}
