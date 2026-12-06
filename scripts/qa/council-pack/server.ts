/**
 * @file scripts/qa/council-pack/server.ts
 * @description Launches an isolated `next start` server stripping 21 production API/secret keys
 *   and forcing outbound Kakao/Email dry-run/disabled flags (`CC-05`).
 */

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

export const STRIP_PROD_KEYS = [
  'SUPABASE_SERVICE_ROLE_KEY',
  'OPENAI_API_KEY',
  'DATA_GO_KR_API_KEY',
  'MOLIT_API_KEY',
  'JUSO_CONFIRM_KEY',
  'KAKAO_REST_API_KEY',
  'VWORLD_API_KEY',
  'BIGKINDS_ACCESS_KEY',
  'NAVER_CLIENT_ID',
  'NAVER_CLIENT_SECRET',
  'SEMAS_API_KEY',
  'ENERGY_API_KEY',
  'YOUTUBE_API_KEY',
  'CRON_SECRET',
  'SOLAPI_API_KEY',
  'SOLAPI_API_SECRET',
  'SOLAPI_SENDER_PHONE',
  'SOLAPI_PFID',
  'RESEND_API_KEY',
  'UNSUBSCRIBE_SECRET',
  'MAGAZINE_SID_SECRET',
] as const;

export function buildIsolatedCouncilEnv(
  baseEnv: NodeJS.ProcessEnv,
  port: number,
): NodeJS.ProcessEnv {
  const cleanEnv: NodeJS.ProcessEnv = { ...baseEnv };
  for (const key of STRIP_PROD_KEYS) {
    delete cleanEnv[key];
  }
  return {
    ...cleanEnv,
    NODE_ENV: 'production',
    PORT: String(port),
    MAGAZINE_SEND_ENABLED: 'false',
    MAGAZINE_SEND_DRY_RUN: 'true',
    MAGAZINE_AUTO_SEND_ALLOWED: 'false',
    MAGAZINE_CRON_GENERATE_ENABLED: 'false',
    ALLOW_DEMO_SEEDS_IN_PROD: '1',
  };
}

async function waitForServerReady(url: string, timeoutMs = 45_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 600));
  }
  throw new Error(`[council-pack] Isolated server failed to respond at ${url} within ${timeoutMs}ms`);
}

export interface IsolatedServerHandle {
  baseUrl: string;
  stop: () => void;
}

export async function startIsolatedCouncilServer(
  rootDir: string,
  port: number,
): Promise<IsolatedServerHandle> {
  const buildIdPath = path.join(rootDir, '.next', 'BUILD_ID');
  if (!fs.existsSync(buildIdPath)) {
    throw new Error(
      `[council-pack] Missing .next/BUILD_ID at ${buildIdPath}. Build first or pass --skip-capture / --surfaces=im,newsletter.`,
    );
  }

  const nextBin = path.join(rootDir, 'node_modules', 'next', 'dist', 'bin', 'next');
  const env = buildIsolatedCouncilEnv(process.env, port);
  const child: ChildProcess = spawn(process.execPath, [nextBin, 'start', '-p', String(port)], {
    cwd: rootDir,
    env,
    stdio: 'ignore',
  });

  const baseUrl = `http://localhost:${port}`;
  try {
    await waitForServerReady(`${baseUrl}/login`);
  } catch (err) {
    stopChildProcess(child);
    throw err;
  }

  return {
    baseUrl,
    stop: () => stopChildProcess(child),
  };
}

function stopChildProcess(child: ChildProcess): void {
  if (!child.pid) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    // ignore cleanup failure
  }
}
