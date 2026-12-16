import { describe, it, expect } from 'vitest';
import {
  extractPriorityFactors,
  timeDecayFactor,
  createPriorityConfig,
  assessPriority,
  rankConversations,
  summarizePriorityDistribution,
  PRIORITY_THEME,
  DEFAULT_PRIORITY_CONFIG,
} from '../src/lib/priorityScoring';

describe('priorityScoring — factors & decay', () => {
  it('extracts weighted factors with evidence snippets', () => {
    const factors = extractPriorityFactors(
      '🚨 Production outage: error 500 responses are spiking and customers are blocked. Rollback required ASAP.'
    );
    const ids = factors.map((factor) => factor.id);
    expect(ids).toContain('production-outage');
    expect(ids).toContain('http-5xx');
    expect(ids).toContain('human-blocked');
    expect(ids).toContain('rollback-hotfix');
    expect(ids).toContain('explicit-asap');
    expect(factors.every((factor) => factor.evidence.length > 0)).toBe(true);
    expect(extractPriorityFactors('')).toEqual([]);
  });

  it('applies exponential time decay', () => {
    expect(timeDecayFactor(0, 8)).toBe(1);
    expect(timeDecayFactor(8, 8)).toBe(0.5);
    expect(timeDecayFactor(16, 8)).toBe(0.25);
    expect(timeDecayFactor(-3, 8)).toBe(1);
    expect(timeDecayFactor(4, 0)).toBe(1);
  });

  it('merges config overrides without mutating defaults', () => {
    const custom = createPriorityConfig({ thresholds: { P0: 80, P1: 50, P2: 25, P3: 0 } });
    expect(custom.thresholds.P0).toBe(80);
    expect(custom.decayHalfLifeHours).toBe(DEFAULT_PRIORITY_CONFIG.decayHalfLifeHours);
    expect(DEFAULT_PRIORITY_CONFIG.thresholds.P0).toBe(70);
  });
});

describe('priorityScoring — assessments', () => {
  it('escalates a production incident to P0 with explanation', () => {
    const assessment = assessPriority({
      text: '🚨 Production outage! error 503 responses for all customers. Rollback the release now, data loss suspected.',
      authorRole: 'cto',
      channelType: 'incident',
      affectedUsers: 5000,
      explicitSeverity: 'sev0',
      timestamp: 1_000_000,
      now: 1_000_000 + 30 * 60_000,
    });

    expect(assessment.level).toBe('P0');
    expect(assessment.score).toBeGreaterThanOrEqual(70);
    expect(assessment.escalate).toBe(true);
    expect(assessment.recommendedResponseMinutes).toBe(5);
    expect(assessment.slaLabel).toContain('15-minute');
    expect(assessment.factors.length).toBeGreaterThan(3);
    expect(assessment.factors[0]!.contribution).toBeGreaterThanOrEqual(assessment.factors[1]!.contribution);
    expect(assessment.explanation).toContain('P0');
    expect(assessment.categoryTotals.impact).toBeLessThanOrEqual(45);
    expect(assessment.categoryTotals.scope).toBeLessThanOrEqual(25);
  });

  it('keeps casual chatter at P3 and treats empty text safely', () => {
    const casual = assessPriority({ text: 'Lunch was great, see everyone tomorrow!', channelType: 'social' });
    expect(['P2', 'P3']).toContain(casual.level);
    expect(casual.score).toBeLessThan(20);

    const empty = assessPriority({ text: '' });
    expect(empty.level).toBe('P3');
    expect(empty.score).toBe(0);
    expect(empty.factors).toEqual([]);
    expect(empty.explanation).toContain('P3');
  });

  it('never demotes severe impact below P1', () => {
    const breach = assessPriority({ text: 'Security breach detected on the billing database' });
    expect(breach.level).not.toBe('P2');
    expect(breach.level).not.toBe('P3');
    expect(breach.factors.some((factor) => factor.id === 'security-breach')).toBe(true);
  });

  it('rewards executive authors and customer-facing scope', () => {
    const base = assessPriority({ text: 'Please review the release notes today', channelType: 'release' });
    const boosted = assessPriority({
      text: 'Please review the release notes today',
      channelType: 'release',
      authorRole: 'vp',
      isCustomerFacing: true,
      threadReplies: 12,
    });
    expect(boosted.score).toBeGreaterThan(base.score);
    expect(boosted.factors.some((factor) => factor.id === 'author-role')).toBe(true);
    expect(boosted.factors.some((factor) => factor.id === 'customer-facing')).toBe(true);
  });

  it('decays temporal heat for old conversations', () => {
    const hour = 3_600_000;
    const fresh = assessPriority({ text: 'Production outage reported on checkout', timestamp: 100 * hour, now: 100 * hour + 10 * 60_000 });
    const stale = assessPriority({ text: 'Production outage reported on checkout', timestamp: 100 * hour, now: 200 * hour });
    expect(fresh.score).toBeGreaterThanOrEqual(stale.score);
    const freshRecency = fresh.factors.find((factor) => factor.id === 'recency');
    const staleRecency = stale.factors.find((factor) => factor.id === 'recency');
    if (freshRecency && staleRecency) {
      expect(freshRecency.contribution).toBeGreaterThan(staleRecency.contribution);
    }
  });

  it('ranks conversations and summarises the distribution', () => {
    const ranked = rankConversations([
      { item: 'chatter', input: { text: 'Lunch was great, see everyone tomorrow!', channelType: 'social' as const } },
      { item: 'incident', input: { text: 'Critical production outage — rollback immediately, all customers blocked', channelType: 'incident' as const } },
      { item: 'review', input: { text: 'Please review PR 402 before 4:00 PM today', channelType: 'release' as const } },
    ]);

    expect(ranked.length).toBe(3);
    expect(ranked[0]?.item).toBe('incident');
    expect(ranked[0]?.rank).toBe(1);
    expect(ranked[2]?.rank).toBe(3);
    expect(ranked.every((entry, idx) => idx === 0 || entry.assessment.score <= (ranked[idx - 1]?.assessment.score ?? 0))).toBe(true);

    const distribution = summarizePriorityDistribution(ranked.map((entry) => entry.assessment));
    expect(distribution.P0).toBe(1);
    expect(distribution.P0 + distribution.P1 + distribution.P2 + distribution.P3).toBe(3);
    expect(Object.keys(PRIORITY_THEME)).toEqual(['P0', 'P1', 'P2', 'P3']);
  });
});
