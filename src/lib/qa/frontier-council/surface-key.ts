/**
 * @file src/lib/qa/frontier-council/surface-key.ts
 * @description Canonical Surface Key Normalization & Candidate File Resolver for Web, IM Slides, and Newsletters.
 *   Enforces posture isolation (`im:<posture>:<archetype>`) so findings across postures never collapse into one bucket.
 */

import type { UxPpgtAxisId } from '../broker-ux-ppgt-loop';
import type { QaFlywheelActivityEvent } from '../redpen-flywheel-analyzer';
import type { CouncilFindingInput } from './types';
import {
  IM_POSTURES,
  NEWSLETTER_EDITIONS,
  NEWSLETTER_SECTIONS,
  type ImPosture,
  type NewsletterEdition,
  type NewsletterSection,
} from './vocab';

const UUID_SEG_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_SEG_RE = /^\d+$/;
const ARCHETYPE_RE = /^A\d{2}$/;

export function normalizeWebRoutePattern(rawPath: string | undefined | null): string | null {
  if (!rawPath || typeof rawPath !== 'string') return null;
  let cleaned = rawPath.trim();
  if (!cleaned) return null;

  cleaned = cleaned.replace(/^https?:\/\/[^/]+/i, '');
  const hashIdx = cleaned.indexOf('#');
  if (hashIdx >= 0) cleaned = cleaned.slice(0, hashIdx);

  let queryTab: string | null = null;
  const qIdx = cleaned.indexOf('?');
  if (qIdx >= 0) {
    const queryStr = cleaned.slice(qIdx + 1);
    cleaned = cleaned.slice(0, qIdx);
    const params = new URLSearchParams(queryStr);
    const tabVal = params.get('tab');
    if (tabVal && /^[a-z0-9_-]{2,24}$/i.test(tabVal)) {
      queryTab = tabVal.toLowerCase();
    }
  }

  if (!cleaned.startsWith('/')) cleaned = `/${cleaned}`;
  cleaned = cleaned.replace(/\/+/g, '/').replace(/\/$/, '') || '/';

  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length >= 2 && (parts[0] === 'dc' || parts[0] === 'im-lite')) {
    return `/${parts[0]}/[seed]`;
  }

  const normalizedParts = parts.map((seg, idx) => {
    const prev = idx > 0 ? parts[idx - 1] : '';
    if (
      prev === 'deal-card' ||
      prev === 'basic-im-studio' ||
      prev === 'buildings' ||
      prev === 'golden-admin'
    ) {
      return '[id]';
    }
    if (UUID_SEG_RE.test(seg) || NUMERIC_SEG_RE.test(seg) || /^bld-\d+$/i.test(seg)) {
      return '[id]';
    }
    return seg;
  });

  const basePath = normalizedParts.length > 0 ? `/${normalizedParts.join('/')}` : '/';
  return queryTab ? `${basePath}?tab=${queryTab}` : basePath;
}

export function normalizeCouncilSurfaceKey(
  finding: Pick<CouncilFindingInput, 'surfaceKind' | 'routePath' | 'artifactRef'>,
): string | null {
  if (finding.surfaceKind === 'web') {
    return normalizeWebRoutePattern(finding.routePath);
  }

  if (finding.surfaceKind === 'im_slide') {
    const posture = finding.artifactRef?.posture;
    const rawArch = (finding.artifactRef?.archetype || '').trim().toUpperCase();
    if (!posture || !(IM_POSTURES as readonly string[]).includes(posture)) {
      return null;
    }
    if (!ARCHETYPE_RE.test(rawArch)) {
      return null;
    }
    return `im:${posture as ImPosture}:${rawArch}`;
  }

  if (finding.surfaceKind === 'newsletter') {
    const edition = finding.artifactRef?.edition;
    const section = finding.artifactRef?.section;
    if (!edition || !(NEWSLETTER_EDITIONS as readonly string[]).includes(edition)) {
      return null;
    }
    if (!section || !(NEWSLETTER_SECTIONS as readonly string[]).includes(section)) {
      return null;
    }
    return `nl:${edition as NewsletterEdition}:${section as NewsletterSection}`;
  }

  return null;
}

export const STEP_SURFACE_MAP: Record<string, string> = {
  'P1-01': '/broker/w/dealcards',
  'P1-02': '/broker/w/dealcards?tab=editor',
  'P1-03': '/broker/w/dealcards',
  'P1-04': '/broker/w/im',
  'P1-05': '/broker/w/im',
  'P2-01': '/dc/[seed]',
  'P2-02': '/im-lite/[seed]',
  'P2-03': '/dc/[seed]',
  'P2-04': 'im:income:A02',
  'P2-05': 'im:income:A24',
  'P3-01': '/broker/w/dealcards?tab=editor',
  'P3-02': 'im:income:A02',
  'P3-03': '/im-lite/[seed]',
  'P3-04': '/dc/[seed]',
  'P3-06': 'nl:monthly:briefing',
  m1: '/broker/w/dealcards',
  m2: '/broker/w/im',
  m3: '/dc/[seed]',
  m4: '/dc/[seed]',
};

export const OPS_BOUNDARY_SURFACE_MAP: Record<string, string> = {
  'public-im-lite': '/im-lite/[seed]',
  public: '/dc/[seed]',
  'workspace:im': '/broker/w/im',
  'workspace:dealcards': '/broker/w/dealcards',
  'workspace:newsletter': '/broker/w/newsletter',
  'workspace:inbox': '/broker/w/inbox',
  root: '/broker',
};

export function normalizeSurfaceTokenToKey(rawSurface: string | undefined | null): string | null {
  if (!rawSurface || typeof rawSurface !== 'string') return null;
  const s = rawSurface.trim();
  if (!s) return null;
  if (s.startsWith('im:') || s.startsWith('nl:')) return s;
  if (s.startsWith('/')) return normalizeWebRoutePattern(s);
  const lower = s.toLowerCase();
  if (OPS_BOUNDARY_SURFACE_MAP[lower]) return OPS_BOUNDARY_SURFACE_MAP[lower];
  if (lower === 'dealcards' || lower === 'dealcard') return '/broker/w/dealcards';
  if (lower === 'im' || lower === 'mobile-im') return '/broker/w/im';
  if (lower === 'inbox') return '/broker/w/inbox';
  if (lower === 'newsletter' || lower === 'magazine') return 'nl:monthly:briefing';
  if (lower === 'broker') return '/broker';
  return null;
}

export function normalizeHumanSurfaceKey(ev: QaFlywheelActivityEvent): string | null {
  const meta =
    ev.metadata && typeof ev.metadata === 'object' && !Array.isArray(ev.metadata)
      ? (ev.metadata as Record<string, unknown>)
      : {};
  if (typeof meta.routePath === 'string' && meta.routePath.trim()) {
    return normalizeWebRoutePattern(meta.routePath);
  }
  if (typeof meta.surface === 'string' && meta.surface.trim()) {
    return normalizeSurfaceTokenToKey(meta.surface);
  }
  if (typeof meta.workspace === 'string' && meta.workspace.trim()) {
    return normalizeSurfaceTokenToKey(meta.workspace);
  }
  return null;
}

/**
 * Resolves deterministic candidate target files for a council consensus cluster.
 * Leaf components allow Tier 0 PR Drafts when rootCause === 'IMPL_DEFECT';
 * shared core renderers/shells naturally trigger `isSharedBlastRadiusFile` -> Tier 2 escalation.
 */
export function inferCouncilCandidateFiles(
  surfaceKey: string,
  axis: UxPpgtAxisId,
): { files: string[]; unknownSurface: boolean } {
  if (surfaceKey.startsWith('im:')) {
    const parts = surfaceKey.split(':');
    const arch = parts[2] || '';
    if (arch === 'A24') {
      return {
        files: ['src/domain/building/mobile-im/pptx/binder/lease-vacancy.ts'],
        unknownSurface: false,
      };
    }
    if (arch === 'A22') {
      return {
        files: ['src/domain/building/mobile-im/pptx/slides/stacking-plan-slide.ts'],
        unknownSurface: false,
      };
    }
    if (arch === 'A06') {
      return {
        files: ['src/domain/building/mobile-im/pptx/utils/location-map-overlay.ts'],
        unknownSurface: false,
      };
    }
    if (arch === 'A23') {
      return {
        files: ['src/domain/building/mobile-im/pptx/binder/yield-summary.ts'],
        unknownSurface: false,
      };
    }
    if (arch === 'A02' || arch === 'A04') {
      return {
        files: ['src/domain/building/mobile-im/pptx/binder/display-areas.ts'],
        unknownSurface: false,
      };
    }
    // Fallback to shared core renderer -> automatically escalated out of Tier 0
    return {
      files: ['src/domain/building/mobile-im/pptx/pptx-renderer.ts'],
      unknownSurface: false,
    };
  }

  if (surfaceKey.startsWith('nl:')) {
    const sec = surfaceKey.split(':')[2] || '';
    if (sec === 'deals') {
      return { files: ['src/domain/magazine/deal-bridge-composer.ts'], unknownSurface: false };
    }
    if (sec === 'headline' || sec === 'briefing' || sec === 'top_news') {
      return {
        files: ['src/domain/magazine/editorial-copy-contract.ts'],
        unknownSurface: false,
      };
    }
    if (sec === 'header' || sec === 'footer' || sec === 'tax_clinic' || sec === 'charts') {
      return { files: ['src/domain/magazine/email-template.tsx'], unknownSurface: false };
    }
    return { files: ['magazine-taskflow.ts'], unknownSurface: true };
  }

  if (surfaceKey === '/dc/[seed]') {
    return {
      files:
        axis === 'C3_safe_domain_fit'
          ? ['src/domain/public-projection/deal-card.ts']
          : ['src/components/teaser/ContactGateModal.tsx'],
      unknownSurface: false,
    };
  }
  if (surfaceKey === '/im-lite/[seed]') {
    return {
      files: ['src/app/im-lite/[buildingId]/ImLiteViewerClient.tsx'],
      unknownSurface: false,
    };
  }
  if (surfaceKey.startsWith('/broker/w/dealcards')) {
    return {
      files: ['src/app/(broker)/broker/w/dealcards/DealcardsWorkspaceClient.tsx'],
      unknownSurface: false,
    };
  }
  if (surfaceKey === '/broker/w/im') {
    return {
      files: ['src/app/(broker)/broker/w/im/ImWorkspaceClient.tsx'],
      unknownSurface: false,
    };
  }
  if (surfaceKey === '/broker/w/inbox') {
    return {
      files: ['src/app/(broker)/broker/w/inbox/InboxWorkspaceClient.tsx'],
      unknownSurface: false,
    };
  }
  if (surfaceKey === '/broker/w/newsletter') {
    return {
      files: ['src/app/(broker)/broker/w/newsletter/NewsletterWorkspaceClient.tsx'],
      unknownSurface: false,
    };
  }
  if (surfaceKey === '/broker') {
    return { files: ['WorkspaceShell.tsx'], unknownSurface: false };
  }

  // Unknown route -> return shared shell so it escalates to Tier 2 safely
  return { files: ['WorkspaceShell.tsx'], unknownSurface: true };
}
