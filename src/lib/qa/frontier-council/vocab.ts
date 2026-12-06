/**
 * @file src/lib/qa/frontier-council/vocab.ts
 * @description Canonical vocabulary & enum constants for the 3-Frontier LLM Council Co-Evolution Loop.
 *   Pure TypeScript — zero Node/Next/React imports.
 */

import type { BrokerUxPersonaId, UxPpgtAxisId } from '../broker-ux-ppgt-loop';

export const FRONTIER_PROVIDERS = ['claude', 'chatgpt', 'gemini'] as const;
export type FrontierProvider = (typeof FRONTIER_PROVIDERS)[number];

export const BUILDER_OPTIONS = ['none', ...FRONTIER_PROVIDERS] as const;
export type BuilderOption = (typeof BUILDER_OPTIONS)[number];

export const COUNCIL_SURFACE_KINDS = ['web', 'im_slide', 'newsletter'] as const;
export type CouncilSurfaceKind = (typeof COUNCIL_SURFACE_KINDS)[number];

export const COUNCIL_PROVIDER_ROLES = [
  'critic',
  'builder_advisory',
  'missing_feed',
  'parse_error',
  'sycophantic_disqualified',
] as const;
export type CouncilProviderRole = (typeof COUNCIL_PROVIDER_ROLES)[number];

export const COUNCIL_SIGNAL_SOURCES = ['human', 'hybrid', 'llm_council'] as const;
export type CouncilSignalSource = (typeof COUNCIL_SIGNAL_SOURCES)[number];

export const COUNCIL_SEVERITIES = ['critical', 'major', 'minor'] as const;
export type CouncilSeverity = (typeof COUNCIL_SEVERITIES)[number];

export const SEV_RANK: Record<CouncilSeverity, number> = {
  critical: 3,
  major: 2,
  minor: 1,
};

export const COUNCIL_ROOT_CAUSES = ['IMPL_DEFECT', 'CONTRACT_CHOICE', 'SPEC_DEFICIT'] as const;
export type CouncilRootCause = (typeof COUNCIL_ROOT_CAUSES)[number];

export const IM_POSTURES = [
  'income',
  'owner_occupied',
  'development',
  'operating',
  'trading',
] as const;
export type ImPosture = (typeof IM_POSTURES)[number];

export const NEWSLETTER_EDITIONS = ['monthly', 'daily', 'special'] as const;
export type NewsletterEdition = (typeof NEWSLETTER_EDITIONS)[number];

export const NEWSLETTER_SECTIONS = [
  'header',
  'headline',
  'briefing',
  'top_news',
  'deals',
  'charts',
  'tax_clinic',
  'footer',
] as const;
export type NewsletterSection = (typeof NEWSLETTER_SECTIONS)[number];

export const COUNCIL_HUNT_ORIGINS = ['taxonomy', 'open'] as const;
export type CouncilHuntOrigin = (typeof COUNCIL_HUNT_ORIGINS)[number];

export const COUNCIL_BLIND_SAMPLE_IDS = [
  'Sample-K',
  'Sample-L',
  'Sample-M',
  'Sample-P',
] as const;
export type CouncilBlindSampleId = (typeof COUNCIL_BLIND_SAMPLE_IDS)[number];

/**
 * Tuning-only personas exposed to external LLM prompts (`BRK-UX-06` & `BRK-UX-10` sealed holdouts strictly excluded).
 */
export const COUNCIL_TUNING_PERSONAS: readonly BrokerUxPersonaId[] = [
  'BRK-UX-01',
  'BRK-UX-02',
  'BRK-UX-03',
  'BRK-UX-04',
  'BRK-UX-05',
  'BRK-UX-07',
  'BRK-UX-08',
  'BRK-UX-09',
] as const;

export const COUNCIL_SEALED_HOLDOUT_PERSONAS: readonly BrokerUxPersonaId[] = [
  'BRK-UX-06',
  'BRK-UX-10',
] as const;

export const DEMO_SYNTHETIC_UUIDS: readonly string[] = [
  'f1111111-1111-1111-1111-111111111111',
  'f2222222-2222-2222-2222-111111111111',
  'f3333333-3333-3333-3333-111111111111',
  'f5555555-5555-5555-5555-111111111111',
  'f4444444-4444-4444-8444-111111111101',
  'f6666666-6666-4666-8666-111111111102',
  'f7777777-7777-4777-8777-111111111103',
] as const;

export type ProviderAxisWeightMatrix = Record<FrontierProvider, Record<UxPpgtAxisId, number>>;
