/**
 * priorityScoring.ts — Explainable P0–P3 priority scoring for CatchUp.
 *
 * Every score is a transparent sum of weighted factors so operators can audit
 * exactly why a conversation was escalated. Factors are grouped into categories
 * (impact, urgency, scope, authority, risk, temporal) and carry human-readable
 * evidence plus the snippet that triggered them.
 */

export type PriorityLevel = 'P0' | 'P1' | 'P2' | 'P3';

export type FactorCategory = 'impact' | 'urgency' | 'scope' | 'authority' | 'risk' | 'temporal';

export interface PriorityFactor {
  id: string;
  label: string;
  category: FactorCategory;
  weight: number;
  evidence: string;
}

export interface ScoredFactor extends PriorityFactor {
  multiplier: number;
  contribution: number;
}

export interface PriorityInput {
  text: string;
  authorRole?: string | null;
  timestamp?: number | null;
  now?: number;
  channelType?: 'incident' | 'release' | 'customer' | 'general' | 'social';
  affectedUsers?: number;
  threadReplies?: number;
  isCustomerFacing?: boolean;
  explicitSeverity?: 'sev0' | 'sev1' | 'sev2' | 'sev3' | null;
}

export interface PriorityConfig {
  thresholds: Record<PriorityLevel, number>;
  /** Hours after which a factor's temporal contribution is halved. */
  decayHalfLifeHours: number;
  /** Maximum contribution from a single category. */
  categoryCaps: Record<FactorCategory, number>;
  roleBoosts: Record<string, number>;
  channelBoosts: Record<NonNullable<PriorityInput['channelType']>, number>;
}

export interface PriorityAssessment {
  level: PriorityLevel;
  score: number;
  factors: ScoredFactor[];
  categoryTotals: Record<FactorCategory, number>;
  explanation: string;
  recommendedResponseMinutes: number;
  escalate: boolean;
  slaLabel: string;
}

export interface RankedConversation<T> {
  item: T;
  assessment: PriorityAssessment;
  rank: number;
}

export const DEFAULT_PRIORITY_CONFIG: PriorityConfig = {
  thresholds: { P0: 70, P1: 45, P2: 20, P3: 0 },
  decayHalfLifeHours: 8,
  categoryCaps: {
    impact: 45,
    urgency: 40,
    scope: 25,
    authority: 15,
    risk: 25,
    temporal: 15,
  },
  roleBoosts: {
    cto: 10,
    ceo: 12,
    vp: 8,
    founder: 10,
    director: 7,
    lead: 5,
    manager: 4,
    oncall: 6,
    sre: 6,
  },
  channelBoosts: {
    incident: 15,
    release: 8,
    customer: 10,
    general: 0,
    social: -8,
  },
};

interface FactorRule {
  id: string;
  label: string;
  category: FactorCategory;
  weight: number;
  pattern: RegExp;
}

/**
 * Ordered rule table. Rules are evaluated in order so evidence listing is stable.
 */
const FACTOR_RULES: FactorRule[] = [
  // Impact
  { id: 'data-loss', label: 'Data loss or corruption', category: 'impact', weight: 30, pattern: /\b(data\s*loss|corrupt(?:ion|ed)?|deleted\s+(?:data|records|table)|dropped\s+table)\b/i },
  { id: 'security-breach', label: 'Security or privacy breach', category: 'impact', weight: 30, pattern: /\b(security\s+(?:breach|incident)|unauthori[sz]ed\s+access|leaked?\s+(?:credentials|keys|tokens)|vulnerability\s+exploit|breach)\b/i },
  { id: 'production-outage', label: 'Production outage', category: 'impact', weight: 26, pattern: /\b(prod(?:uction)?\s+(?:outage|down|degraded|incident)|site\s+is\s+down|service\s+unavailable|total\s+outage)\b/i },
  { id: 'http-5xx', label: 'Server error storm', category: 'impact', weight: 18, pattern: /\b(error\s*50[0234]|5xx|500\s+responses|502\s+bad\s+gateway|503\s+service|504\s+gateway)\b/i },
  { id: 'latency', label: 'Latency or timeout degradation', category: 'impact', weight: 10, pattern: /\b(latency\s+(?:spiked|increased|degraded)|timed?\s*out|unresponsive|slow\s+responses?)\b/i },
  { id: 'resource-exhaustion', label: 'Resource exhaustion', category: 'impact', weight: 12, pattern: /\b(cpu|memory|disk|connection\s+pool|queue)\b.{0,24}\b(spiked|exhausted|full|maxed|saturated|at\s+100%)\b/i },
  { id: 'revenue', label: 'Revenue impact', category: 'impact', weight: 14, pattern: /\b(revenue|billing|payment\s+failures?|checkout\s+broken|refunds?)\b/i },

  // Urgency
  { id: 'explicit-asap', label: 'Explicit ASAP/immediate demand', category: 'urgency', weight: 14, pattern: /\b(asap|immediately|right\s+now|emergency|drop\s+everything|time[-\s]?sensitive)\b/i },
  { id: 'deadline-today', label: 'Deadline today', category: 'urgency', weight: 12, pattern: /\b(today|tonight|eod|cob|end\s+of\s+day|before\s+\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i },
  { id: 'human-blocked', label: 'Someone is blocked', category: 'urgency', weight: 13, pattern: /\b(block(?:ed|er|ing)|cannot\s+(?:proceed|continue|ship|merge)|can'?t\s+(?:proceed|ship|merge)|waiting\s+on\s+you|stuck)\b/i },
  { id: 'rollback-hotfix', label: 'Rollback or hotfix required', category: 'urgency', weight: 14, pattern: /\b(roll\s*back|revert\s+the\s+release|hotfix|patch\s+now)\b/i },
  { id: 'critical-marker', label: 'Critical marker', category: 'urgency', weight: 12, pattern: /(?:🚨|🔥|‼️)|\b(critical|urgent|sev[01]|p0)\b/i },

  // Scope
  { id: 'all-customers', label: 'All customers affected', category: 'scope', weight: 16, pattern: /\b(all\s+(?:customers|users|tenants)|everyone\s+is\s+affected|company[-\s]?wide|global(?:ly)?\s+(?:outage|affected))\b/i },
  { id: 'multiple-teams', label: 'Cross-team impact', category: 'scope', weight: 8, pattern: /\b(cross[-\s]?team|multiple\s+teams|all\s+hands|org[-\s]?wide)\b/i },
  { id: 'customer-escalation', label: 'Customer escalation', category: 'scope', weight: 12, pattern: /\b(escalat(?:ed|ion)|enterprise\s+customer|key\s+account|churn\s+risk|sla\s+(?:breach|violation))\b/i },

  // Authority
  { id: 'exec-request', label: 'Executive request', category: 'authority', weight: 10, pattern: /\b(ceo|cto|vp|founder|board|leadership)\b.{0,24}\b(wants?|needs?|asked|requested|approved|signed\s+off)\b/i },
  { id: 'named-assignment', label: 'Direct assignment', category: 'authority', weight: 6, pattern: /\b(@you|assigned\s+to\s+you|your\s+action|please\s+(?:handle|own|take))\b/i },

  // Risk
  { id: 'compliance', label: 'Compliance or audit exposure', category: 'risk', weight: 14, pattern: /\b(compliance|audit|gdpr|hipaa|soc\s*2|regulatory|legal\s+review)\b/i },
  { id: 'vuln-cve', label: 'Known vulnerability', category: 'risk', weight: 16, pattern: /\b(CVE-\d{4}-\d+|zero[-\s]?day|exploit(?:ed|able)?)\b/i },
  { id: 'public-relations', label: 'Public visibility', category: 'risk', weight: 10, pattern: /\b(press|public\s+statement|social\s+media\s+storm|status\s+page|twitter|x\.com)\b/i },
];

const LEVEL_ORDER: PriorityLevel[] = ['P0', 'P1', 'P2', 'P3'];

const RESPONSE_SLA: Record<PriorityLevel, { minutes: number; label: string; escalate: boolean }> = {
  P0: { minutes: 5, label: '15-minute response SLA', escalate: true },
  P1: { minutes: 30, label: '1-hour response SLA', escalate: false },
  P2: { minutes: 240, label: '4-hour response SLA', escalate: false },
  P3: { minutes: 1440, label: 'Next business day', escalate: false },
};

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function snippetAround(text: string, matchIndex: number, length: number): string {
  const start = Math.max(0, matchIndex - 28);
  const end = Math.min(text.length, matchIndex + length + 28);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return `${prefix}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${suffix}`;
}

/**
 * Extracts raw, unscored factors from free text.
 */
export function extractPriorityFactors(text: string): PriorityFactor[] {
  const factors: PriorityFactor[] = [];
  if (!text.trim()) return factors;

  for (const rule of FACTOR_RULES) {
    const match = rule.pattern.exec(text);
    if (!match) continue;
    factors.push({
      id: rule.id,
      label: rule.label,
      category: rule.category,
      weight: rule.weight,
      evidence: snippetAround(text, match.index, match[0].length),
    });
  }
  return factors;
}

/**
 * Exponential time decay for stale conversations. Fresh messages keep 100% of
 * their temporal weight; after `halfLifeHours` the weight drops to 50%.
 */
export function timeDecayFactor(ageHours: number, halfLifeHours: number): number {
  if (!Number.isFinite(ageHours) || ageHours <= 0) return 1;
  if (!Number.isFinite(halfLifeHours) || halfLifeHours <= 0) return 1;
  return round(0.5 ** (ageHours / halfLifeHours), 4);
}

/**
 * Creates a config by deep-merging partial overrides into the defaults.
 */
export function createPriorityConfig(overrides: Partial<PriorityConfig> = {}): PriorityConfig {
  return {
    thresholds: { ...DEFAULT_PRIORITY_CONFIG.thresholds, ...(overrides.thresholds ?? {}) },
    decayHalfLifeHours: overrides.decayHalfLifeHours ?? DEFAULT_PRIORITY_CONFIG.decayHalfLifeHours,
    categoryCaps: { ...DEFAULT_PRIORITY_CONFIG.categoryCaps, ...(overrides.categoryCaps ?? {}) },
    roleBoosts: { ...DEFAULT_PRIORITY_CONFIG.roleBoosts, ...(overrides.roleBoosts ?? {}) },
    channelBoosts: { ...DEFAULT_PRIORITY_CONFIG.channelBoosts, ...(overrides.channelBoosts ?? {}) },
  };
}

/**
 * Computes a full, explainable priority assessment for a single conversation.
 */
export function assessPriority(input: PriorityInput, config: PriorityConfig = DEFAULT_PRIORITY_CONFIG): PriorityAssessment {
  const text = input.text ?? '';
  const rawFactors = extractPriorityFactors(text);
  const scored: ScoredFactor[] = [];
  const categoryTotals: Record<FactorCategory, number> = {
    impact: 0,
    urgency: 0,
    scope: 0,
    authority: 0,
    risk: 0,
    temporal: 0,
  };

  // Group factors by category first to apply the per-category multiplier.
  const byCategory = new Map<FactorCategory, PriorityFactor[]>();
  for (const factor of rawFactors) {
    const bucket = byCategory.get(factor.category) ?? [];
    bucket.push(factor);
    byCategory.set(factor.category, bucket);
  }

  for (const [category, factors] of byCategory.entries()) {
    // Strongest factor counts fully; additional factors in the same category
    // earn 60%, 36%, ... of their weight (configurable cap below).
    const sorted = [...factors].sort((a, b) => b.weight - a.weight);
    sorted.forEach((factor, index) => {
      const multiplier = round(0.6 ** index, 3);
      const contribution = factor.weight * multiplier;
      scored.push({ ...factor, multiplier, contribution: round(contribution, 2) });
      categoryTotals[category] += contribution;
    });
  }

  // Contextual boosts — modelled as synthetic factors so they stay auditable.
  const pushContextFactor = (id: string, label: string, category: FactorCategory, weight: number, evidence: string) => {
    if (weight <= 0) return;
    scored.push({ id, label, category, weight, multiplier: 1, contribution: round(weight, 2), evidence });
    categoryTotals[category] += weight;
  };

  if (input.authorRole) {
    const roleKey = input.authorRole.trim().toLowerCase();
    const boost = config.roleBoosts[roleKey] ?? 0;
    if (boost > 0) {
      pushContextFactor('author-role', `Author role: ${input.authorRole}`, 'authority', boost, `Sender role "${input.authorRole}"`);
    }
  }

  if (input.channelType) {
    const boost = config.channelBoosts[input.channelType] ?? 0;
    if (boost !== 0) {
      pushContextFactor('channel-type', `Channel type: ${input.channelType}`, 'scope', boost, `Conversation in a ${input.channelType} channel`);
    }
  }

  if (input.isCustomerFacing) {
    pushContextFactor('customer-facing', 'Customer-facing conversation', 'scope', 8, 'Channel is marked customer-facing');
  }

  if (typeof input.affectedUsers === 'number') {
    const users = input.affectedUsers;
    if (users >= 1000) pushContextFactor('affected-users', '1,000+ users affected', 'scope', 16, `${users.toLocaleString()} users impacted`);
    else if (users >= 100) pushContextFactor('affected-users', '100+ users affected', 'scope', 10, `${users} users impacted`);
    else if (users >= 10) pushContextFactor('affected-users', '10+ users affected', 'scope', 5, `${users} users impacted`);
  }

  if (typeof input.threadReplies === 'number' && input.threadReplies >= 8) {
    pushContextFactor('thread-heat', 'High thread activity', 'urgency', Math.min(8, Math.floor(input.threadReplies / 4)), `${input.threadReplies} replies in thread`);
  }

  if (input.explicitSeverity) {
    const map: Record<NonNullable<PriorityInput['explicitSeverity']>, { w: number; label: string }> = {
      sev0: { w: 30, label: 'Explicit SEV0' },
      sev1: { w: 22, label: 'Explicit SEV1' },
      sev2: { w: 12, label: 'Explicit SEV2' },
      sev3: { w: 4, label: 'Explicit SEV3' },
    };
    const entry = map[input.explicitSeverity];
    pushContextFactor('explicit-severity', entry.label, 'impact', entry.w, `Sender declared ${input.explicitSeverity.toUpperCase()}`);
  }

  // Temporal factor: a fresh high-signal conversation gets a small recency
  // boost; old conversations gradually lose "hotness" but never below zero.
  if (typeof input.timestamp === 'number' && typeof input.now === 'number' && scored.length > 0) {
    const ageHours = Math.max(0, (input.now - input.timestamp) / 3_600_000);
    const decay = timeDecayFactor(ageHours, config.decayHalfLifeHours);
    const baseHeat = Math.min(12, scored.reduce((sum, factor) => sum + factor.contribution, 0) * 0.12);
    const temporal = round(baseHeat * decay, 2);
    if (temporal > 0.01) {
      pushContextFactor(
        'recency',
        ageHours < 1 ? 'Active right now' : ageHours < 6 ? 'Recent activity' : 'Aging conversation',
        'temporal',
        temporal,
        `Last activity ${round(ageHours, 1)}h ago (decay ${decay})`
      );
    }
  }

  // Apply category caps and compute totals.
  const cappedTotals: Record<FactorCategory, number> = { ...categoryTotals };
  let score = 0;
  for (const category of Object.keys(cappedTotals) as FactorCategory[]) {
    const cap = config.categoryCaps[category];
    if (typeof cap === 'number' && cappedTotals[category] > cap) {
      // Scale down all factors in this category proportionally so explanations stay consistent.
      const scale = cap / cappedTotals[category];
      for (const factor of scored) {
        if (factor.category === category) {
          factor.contribution = round(factor.contribution * scale, 2);
        }
      }
      cappedTotals[category] = cap;
    }
    score += cappedTotals[category];
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  let level: PriorityLevel = 'P3';
  for (const candidate of LEVEL_ORDER) {
    if (score >= config.thresholds[candidate]) {
      level = candidate;
      break;
    }
  }

  // Hard overrides: an explicit outage or data-loss rule cannot be lower than P1,
  // and a matching P0 signal set cannot be demoted by low context.
  const hasSevereImpact = scored.some((f) => f.id === 'data-loss' || f.id === 'security-breach' || f.id === 'production-outage');
  if (hasSevereImpact && (level === 'P2' || level === 'P3')) level = 'P1';

  const sla = RESPONSE_SLA[level];
  return {
    level,
    score,
    factors: scored.sort((a, b) => b.contribution - a.contribution || a.id.localeCompare(b.id)),
    categoryTotals: cappedTotals,
    explanation: explainPriority({ level, score, factors: scored, sla }),
    recommendedResponseMinutes: sla.minutes,
    escalate: sla.escalate || (hasSevereImpact && level === 'P0'),
    slaLabel: sla.label,
  };
}

/**
 * Produces a one-line human-readable explanation plus the top contributing factors.
 */
export function explainPriority(assessment: {
  level: PriorityLevel;
  score: number;
  factors: ScoredFactor[];
  sla: { minutes: number; label: string; escalate: boolean };
}): string {
  const top = assessment.factors
    .filter((factor) => factor.contribution > 0)
    .slice(0, 3)
    .map((factor) => `${factor.label} (+${factor.contribution})`);
  if (top.length === 0) {
    return `${assessment.level} (score ${assessment.score}) — no escalation signals detected; ${assessment.sla.label}.`;
  }
  return `${assessment.level} (score ${assessment.score}) driven by ${top.join(', ')}; ${assessment.sla.label}.`;
}

/**
 * Sorts conversations by descending score and tags each with its 1-based rank.
 * Ties preserve input order for stable rendering.
 */
export function rankConversations<T>(
  items: Array<{ item: T; input: PriorityInput }>,
  config: PriorityConfig = DEFAULT_PRIORITY_CONFIG
): Array<RankedConversation<T>> {
  return items
    .map(({ item, input }) => ({ item, assessment: assessPriority(input, config) }))
    .sort((a, b) => b.assessment.score - a.assessment.score)
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

/**
 * Returns a compact histogram of priority levels for a set of assessments.
 */
export function summarizePriorityDistribution(assessments: PriorityAssessment[]): Record<PriorityLevel, number> {
  const summary: Record<PriorityLevel, number> = { P0: 0, P1: 0, P2: 0, P3: 0 };
  for (const assessment of assessments) summary[assessment.level] += 1;
  return summary;
}

/**
 * Helper for UIs: maps a level to design tokens (accent colour + label).
 */
export const PRIORITY_THEME: Record<PriorityLevel, { label: string; accent: string; description: string }> = {
  P0: { label: 'Critical', accent: '#ff4d4f', description: 'Active outage or severe business impact — respond now.' },
  P1: { label: 'High', accent: '#ff922b', description: 'Important deliverable or blocker needing attention today.' },
  P2: { label: 'Moderate', accent: '#fcc419', description: 'Normal coordination with clear owners.' },
  P3: { label: 'Low', accent: '#51cf66', description: 'Informational or social chatter.' },
};
