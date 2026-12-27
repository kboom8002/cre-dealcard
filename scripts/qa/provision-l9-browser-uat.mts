/**
 * L9(3^4) Orthogonal 9-Persona Frontier Browser UAT Provisioner / Resetter / Cleaner
 *
 * Usage:
 *   npm run qa:l9:provision   # Creates/updates uat-l9-p01..p09@credeal.test + ready-prompts in .data/l9-browser-uat/
 *   npm run qa:l9:status      # Prints live row counts for the 9 isolated test accounts
 *   npm run qa:l9:reset       # Wipes data created during UAT runs while keeping the 9 login accounts ready
 *   npm run qa:l9:cleanup     # Deletes ALL DB rows + ALL 9 auth users and asserts residualRows = 0
 *
 * Safety Invariants:
 * - Hard-locked to ^uat-l9-p0[1-9]@credeal\.test$ ONLY.
 * - NEVER touches gyoseok, xanova, yaky99, or e2e-playwright@credeal.test.
 * - Passwords & ready-to-paste credential prompts are written ONLY to gitignored `.data/l9-browser-uat/`.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  L9_ORTHOGONAL_PERSONAS,
  renderPersonaBrowserPromptMarkdown,
  type FrontierBrowserProvider,
  type L9BrokerPersonaSpec,
} from '../../src/lib/qa/l9-orthogonal-browser-uat.ts';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

const SAFE_L9_EMAIL_RE = /^uat-l9-p0[1-9]@credeal\.test$/;
const FORBIDDEN_EMAIL_SUBSTRINGS = ['gyoseok', 'xanova', 'yaky99', 'e2e-playwright'];

const DATA_DIR = path.resolve(process.cwd(), '.data/l9-browser-uat');
const READY_PROMPTS_DIR = path.join(DATA_DIR, 'ready-prompts');
const REPORTS_DIR = path.join(DATA_DIR, 'reports');
const CREDENTIALS_PATH = path.join(DATA_DIR, 'credentials.local.json');
const BASE_URL = (process.env.CREDEAL_BASE_URL || 'https://www.credeal.net').replace(/\/$/, '');

type ActionMode = 'provision' | 'reset' | 'cleanup' | 'status';

interface StoredCredentialEntry {
  personaId: string;
  provider: FrontierBrowserProvider;
  email: string;
  password: string;
  userId: string;
  startsAtZeroProfile: boolean;
  pilotFastTrack: boolean;
}

interface StoredCredentialsFile {
  generatedAtIso: string;
  loginUrl: string;
  accounts: StoredCredentialEntry[];
}

function assertSafeL9Email(email: string): void {
  const lower = email.trim().toLowerCase();
  if (!SAFE_L9_EMAIL_RE.test(lower)) {
    throw new Error(`SECURITY BLOCK: Refusing non-L9 email "${email}"`);
  }
  for (const forbidden of FORBIDDEN_EMAIL_SUBSTRINGS) {
    if (lower.includes(forbidden)) {
      throw new Error(`SECURITY BLOCK: Forbidden protected account substring "${forbidden}"`);
    }
  }
}

function parseActionArg(): { action: ActionMode; rotatePassword: boolean } {
  const actionArg = process.argv.find((a) => a.startsWith('--action='))?.split('=')[1] || 'status';
  if (!['provision', 'reset', 'cleanup', 'status'].includes(actionArg)) {
    throw new Error(`Invalid --action=${actionArg}. Expected provision | reset | cleanup | status`);
  }
  const rotatePassword = process.argv.includes('--rotate-password');
  return { action: actionArg as ActionMode, rotatePassword };
}

function generateStrongTestPassword(personaId: string, seedHex: string): string {
  const num = personaId.slice(-2);
  return `CreL9!${num}_${seedHex.slice(0, 10)}Aa`;
}

async function listExistingL9Users(
  sb: SupabaseClient,
): Promise<Map<string, { id: string; email: string }>> {
  // Resolve ONLY the 9 isolated L9 emails individually via generateLink (never full-table listUsers,
  // which can fail on unrelated legacy auth.users rows and touches non-L9 rows).
  const found = new Map<string, { id: string; email: string }>();
  for (const p of L9_ORTHOGONAL_PERSONAS) {
    assertSafeL9Email(p.testEmail);
    const em = p.testEmail.toLowerCase();
    const { data, error } = await sb.auth.admin.generateLink({
      type: 'magiclink',
      email: em,
    });
    if (!error && data?.user?.id) {
      found.set(em, { id: data.user.id, email: em });
    }
  }
  return found;
}

async function wipePersonaCreatedData(
  sb: SupabaseClient,
  userId: string,
  opts: { deleteProfileAndAuth: boolean },
): Promise<number> {
  const { data: bpRow } = await sb
    .from('broker_profiles')
    .select('slug')
    .eq('user_id', userId)
    .maybeSingle();
  const brokerKeys = Array.from(new Set([userId, bpRow?.slug].filter(Boolean))) as string[];

  const [{ data: bldLite }, { data: bldMain }, { data: wsRows }, { data: edRowsByUser }, { data: edRowsByKey }] =
    await Promise.all([
      sb.from('building_ssot_lite').select('id').eq('owner_id', userId),
      sb.from('buildings').select('id').eq('owner_id', userId),
      sb.from('workspace_items').select('id, building_id, legacy_id').eq('owner_id', userId),
      sb.from('magazine_editions').select('id').eq('broker_user_id', userId),
      brokerKeys.length > 0
        ? sb.from('magazine_editions').select('id').in('broker_id', brokerKeys)
        : Promise.resolve({ data: [] as Array<{ id: string }> }),
    ]);
  const bldIds = Array.from(
    new Set(
      [
        ...(bldLite || []).map((r) => r.id),
        ...(bldMain || []).map((r) => r.id),
        ...(wsRows || []).flatMap((r: any) => [r.building_id, r.legacy_id, r.id]),
      ].filter(Boolean),
    ),
  );
  const edIds = Array.from(
    new Set([...(edRowsByUser || []).map((r) => r.id), ...(edRowsByKey || []).map((r) => r.id)].filter(Boolean)),
  );
  const ownedEntityIds = Array.from(new Set([...bldIds, ...edIds, ...brokerKeys].filter(Boolean)));

  if (bldIds.length > 0) {
    await sb.from('im_share_links').delete().in('building_id', bldIds);
    await sb.from('im_pro_grants').delete().in('building_id', bldIds);
    await sb.from('gate_requests').delete().in('building_id', bldIds);
    await sb.from('im_inquiry_requests').delete().in('building_id', bldIds);
    await sb.from('document_objects').delete().in('building_id', bldIds);
    const { data: tcRows } = await sb.from('teaser_configs').select('id').in('building_id', bldIds);
    const tcIds = (tcRows || []).map((r: any) => r.id).filter(Boolean);
    if (tcIds.length > 0) {
      await sb.from('teaser_events').delete().in('teaser_config_id', tcIds);
    }
    await sb.from('teaser_configs').delete().in('building_id', bldIds);
    for (const bid of bldIds) {
      await sb.from('activity_events').delete().eq('metadata->>building_id', bid);
    }
  }
  if (ownedEntityIds.length > 0) {
    await sb.from('activity_events').delete().in('entity_id', ownedEntityIds);
  }
  await sb.from('im_share_links').delete().eq('broker_id', userId);
  await sb.from('gate_requests').delete().eq('requester_id', userId);
  await sb.from('im_inquiry_requests').delete().eq('broker_user_id', userId);
  await sb.from('broker_clients').delete().eq('broker_id', userId);
  await sb.from('in_app_notifications').delete().eq('user_id', userId);
  await sb.from('ai_revision_diffs').delete().eq('broker_id', userId);
  await sb.from('magazine_issues').delete().in('broker_id', brokerKeys);
  await sb.from('magazine_editions').delete().in('broker_id', brokerKeys);
  await sb.from('magazine_editions').delete().eq('broker_user_id', userId);
  await sb.from('magazine_subscribers').delete().in('broker_id', brokerKeys);
  await sb.from('workspace_items').delete().eq('owner_id', userId);
  await sb.from('activity_events').delete().eq('actor_id', userId);
  await sb.from('activity_events').delete().eq('metadata->>broker_id', userId);
  for (const bk of brokerKeys) {
    await sb.from('activity_events').delete().eq('metadata->>broker_id', bk);
  }
  await sb.from('broker_memos').delete().eq('user_id', userId);
  await sb.from('building_ssot_lite').delete().eq('owner_id', userId);
  await sb.from('buildings').delete().eq('owner_id', userId);

  if (opts.deleteProfileAndAuth) {
    await sb.from('broker_profiles').delete().eq('user_id', userId);
    await sb.from('profiles').delete().eq('id', userId);
    await sb.auth.admin.deleteUser(userId);
  }

  const [rWs, rBld, rEd, rCli, rInq, rAct, rBp, rPr] = await Promise.all([
    sb.from('workspace_items').select('id', { count: 'exact', head: true }).eq('owner_id', userId),
    sb.from('building_ssot_lite').select('id', { count: 'exact', head: true }).eq('owner_id', userId),
    sb.from('magazine_editions').select('id', { count: 'exact', head: true }).eq('broker_user_id', userId),
    sb.from('broker_clients').select('id', { count: 'exact', head: true }).eq('broker_id', userId),
    sb.from('im_inquiry_requests').select('id', { count: 'exact', head: true }).eq('broker_user_id', userId),
    sb.from('activity_events').select('id', { count: 'exact', head: true }).or(`actor_id.eq.${userId},metadata->>broker_id.eq.${userId}`),
    sb.from('broker_profiles').select('user_id', { count: 'exact', head: true }).eq('user_id', userId),
    sb.from('profiles').select('id', { count: 'exact', head: true }).eq('id', userId),
  ]);

  const dataResidual =
    (rWs.count || 0) +
    (rBld.count || 0) +
    (rEd.count || 0) +
    (rCli.count || 0) +
    (rInq.count || 0) +
    (rAct.count || 0);
  if (opts.deleteProfileAndAuth) {
    return dataResidual + (rBp.count || 0) + (rPr.count || 0);
  }
  return dataResidual;
}

async function seedPersonaProfileState(
  sb: SupabaseClient,
  userId: string,
  persona: L9BrokerPersonaSpec,
): Promise<void> {
  if (persona.startsAtZeroProfile) {
    await sb.from('broker_profiles').delete().eq('user_id', userId);
    const { error: pErr } = await sb.from('profiles').upsert(
      {
        id: userId,
        role: 'broker',
        display_name: '',
        company: '',
        phone: '',
        tagline: '',
      },
      { onConflict: 'id' },
    );
    if (pErr) throw new Error(`profiles zero-seed failed (${persona.personaId}): ${pErr.message}`);
    return;
  }

  const slug = `uat-${persona.personaId.toLowerCase()}`;
  const { error: profErr } = await sb.from('profiles').upsert(
    {
      id: userId,
      role: 'broker',
      display_name: persona.nameKo,
      company: persona.officeNameKo,
      phone: persona.officePhone,
      tagline: `${persona.regionFocusKo} 상업용 빌딩 전담`,
    },
    { onConflict: 'id' },
  );
  if (profErr) throw new Error(`profiles seed failed (${persona.personaId}): ${profErr.message}`);

  const { error: bpErr } = await sb.from('broker_profiles').upsert(
    {
      user_id: userId,
      slug,
      representative_name: persona.nameKo,
      office_reg_number: persona.officeRegNumber,
      office_address: persona.officeAddressKo,
      is_public: true,
    },
    { onConflict: 'user_id' },
  );
  if (bpErr) throw new Error(`broker_profiles seed failed (${persona.personaId}): ${bpErr.message}`);
}

function writeReadyPromptBundles(creds: StoredCredentialsFile): void {
  fs.mkdirSync(READY_PROMPTS_DIR, { recursive: true });
  fs.mkdirSync(REPORTS_DIR, { recursive: true });

  const pwByPersona = new Map(creds.accounts.map((a) => [a.personaId, a.password]));

  const byProvider: Record<FrontierBrowserProvider, string[]> = {
    claude: [],
    chatgpt: [],
    gemini: [],
  };
  const pilotBlocks: string[] = [];

  for (const p of L9_ORTHOGONAL_PERSONAS) {
    const block = renderPersonaBrowserPromptMarkdown(p, {
      passwordPlaceholder: pwByPersona.get(p.personaId) || '<MISSING_PW>',
      baseUrl: BASE_URL,
    });
    byProvider[p.assignedProvider].push(block);
    if (p.pilotFastTrack) {
      pilotBlocks.push(block);
    }
  }

  fs.writeFileSync(
    path.join(READY_PROMPTS_DIR, 'CLAUDE-READY.md'),
    `# Claude Browser / Computer Use 실계정 주입 실행 프롬프트 (L9-P01 ~ L9-P03)\n\n${byProvider.claude.join('\n---\n\n')}`,
    'utf8',
  );
  fs.writeFileSync(
    path.join(READY_PROMPTS_DIR, 'CHATGPT-READY.md'),
    `# ChatGPT Agent / Operator 실계정 주입 실행 프롬프트 (L9-P04 ~ L9-P06)\n\n${byProvider.chatgpt.join('\n---\n\n')}`,
    'utf8',
  );
  fs.writeFileSync(
    path.join(READY_PROMPTS_DIR, 'GEMINI-READY.md'),
    `# Gemini Browser Agent 실계정 주입 실행 프롬프트 (L9-P07 ~ L9-P09)\n\n${byProvider.gemini.join('\n---\n\n')}`,
    'utf8',
  );
  fs.writeFileSync(
    path.join(READY_PROMPTS_DIR, 'PILOT-3-FAST-READY.md'),
    `# 30분 고속 파일럿 (Claude P01 · ChatGPT P05 · Gemini P09 — 3대 뷰포트·3대 메모·3대 Veto 완비)\n\n${pilotBlocks.join('\n---\n\n')}`,
    'utf8',
  );
}

async function main() {
  for (const p of L9_ORTHOGONAL_PERSONAS) {
    assertSafeL9Email(p.testEmail);
  }

  const { action, rotatePassword } = parseActionArg();
  const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!sbUrl || !sbKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
  }
  const sb = createClient(sbUrl, sbKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const existingUsers = await listExistingL9Users(sb);

  if (action === 'status') {
    console.log(`=== L9 Browser UAT Status (${existingUsers.size}/9 auth accounts active) ===`);
    for (const p of L9_ORTHOGONAL_PERSONAS) {
      const u = existingUsers.get(p.testEmail);
      if (!u) {
        console.log(`- [${p.personaId}] ${p.testEmail} (${p.assignedProvider}): NOT_PROVISIONED`);
        continue;
      }
      const [ws, bld, ed, bp] = await Promise.all([
        sb.from('workspace_items').select('id', { count: 'exact', head: true }).eq('owner_id', u.id),
        sb.from('building_ssot_lite').select('id', { count: 'exact', head: true }).eq('owner_id', u.id),
        sb.from('magazine_editions').select('id', { count: 'exact', head: true }).eq('broker_user_id', u.id),
        sb.from('broker_profiles').select('user_id', { count: 'exact', head: true }).eq('user_id', u.id),
      ]);
      console.log(
        `- [${p.personaId}] ${p.testEmail} (${p.assignedProvider}) uid=${u.id.slice(0, 8)}… ws=${ws.count || 0} bld=${bld.count || 0} nl=${ed.count || 0} brokerProfile=${bp.count || 0}`,
      );
    }
    return;
  }

  if (action === 'cleanup') {
    let totalResidual = 0;
    for (const p of L9_ORTHOGONAL_PERSONAS) {
      const u = existingUsers.get(p.testEmail);
      if (!u) continue;
      const res = await wipePersonaCreatedData(sb, u.id, { deleteProfileAndAuth: true });
      totalResidual += res;
      console.log(`🧹 Deleted [${p.personaId}] ${p.testEmail} (residual=${res})`);
    }
    const afterUsers = await listExistingL9Users(sb);
    console.log(`✅ L9 Cleanup complete: residualRows=${totalResidual}, leftoverAuthUsers=${afterUsers.size}`);
    if (totalResidual > 0 || afterUsers.size > 0) {
      process.exitCode = 1;
    }
    return;
  }

  if (action === 'reset') {
    let totalResidual = 0;
    for (const p of L9_ORTHOGONAL_PERSONAS) {
      const u = existingUsers.get(p.testEmail);
      if (!u) {
        console.log(`⚠️ [${p.personaId}] ${p.testEmail} not provisioned yet — run npm run qa:l9:provision`);
        continue;
      }
      const res = await wipePersonaCreatedData(sb, u.id, { deleteProfileAndAuth: false });
      await seedPersonaProfileState(sb, u.id, p);
      totalResidual += res;
      console.log(`🔄 Reset [${p.personaId}] ${p.testEmail} (residualDataRows=${res}, zeroProfile=${p.startsAtZeroProfile})`);
    }
    console.log(`✅ L9 Reset complete: residualDataRows=${totalResidual}`);
    return;
  }

  // action === 'provision'
  fs.mkdirSync(DATA_DIR, { recursive: true });
  let prevPasswords = new Map<string, string>();
  if (!rotatePassword && fs.existsSync(CREDENTIALS_PATH)) {
    try {
      const prev = JSON.parse(fs.readFileSync(CREDENTIALS_PATH, 'utf8')) as StoredCredentialsFile;
      prevPasswords = new Map((prev.accounts || []).map((a) => [a.personaId, a.password]));
    } catch {
      // ignore invalid previous file
    }
  }

  const storedAccounts: StoredCredentialEntry[] = [];
  for (const p of L9_ORTHOGONAL_PERSONAS) {
    assertSafeL9Email(p.testEmail);
    const seedHex = crypto.randomBytes(8).toString('hex');
    const password = prevPasswords.get(p.personaId) || generateStrongTestPassword(p.personaId, seedHex);
    const existing = existingUsers.get(p.testEmail);
    let userId = '';

    if (existing) {
      userId = existing.id;
      const { error: updErr } = await sb.auth.admin.updateUserById(userId, {
        password,
        email_confirm: true,
        user_metadata: { role: 'broker', l9_persona_id: p.personaId },
      });
      if (updErr) throw new Error(`updateUserById(${p.testEmail}) failed: ${updErr.message}`);
    } else {
      const { data: created, error: createErr } = await sb.auth.admin.createUser({
        email: p.testEmail,
        password,
        email_confirm: true,
        user_metadata: { role: 'broker', l9_persona_id: p.personaId },
      });
      if (createErr || !created?.user?.id) {
        throw new Error(`createUser(${p.testEmail}) failed: ${createErr?.message || 'missing user id'}`);
      }
      userId = created.user.id;
    }

    await wipePersonaCreatedData(sb, userId, { deleteProfileAndAuth: false });
    await seedPersonaProfileState(sb, userId, p);

    storedAccounts.push({
      personaId: p.personaId,
      provider: p.assignedProvider,
      email: p.testEmail,
      password,
      userId,
      startsAtZeroProfile: p.startsAtZeroProfile,
      pilotFastTrack: p.pilotFastTrack,
    });
    console.log(
      `✅ Provisioned [${p.personaId}] ${p.testEmail} (${p.assignedProvider.toUpperCase()}, zeroProfile=${p.startsAtZeroProfile}, pilot=${p.pilotFastTrack})`,
    );
  }

  const credsPayload: StoredCredentialsFile = {
    generatedAtIso: new Date().toISOString(),
    loginUrl: `${BASE_URL}/login?switch=1`,
    accounts: storedAccounts,
  };
  fs.writeFileSync(CREDENTIALS_PATH, JSON.stringify(credsPayload, null, 2), 'utf8');
  writeReadyPromptBundles(credsPayload);

  console.log(`\n🔐 Local credentials saved to: ${CREDENTIALS_PATH}`);
  console.log(`📋 Ready-to-paste prompts generated in: ${READY_PROMPTS_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
