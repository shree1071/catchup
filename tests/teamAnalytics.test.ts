import { describe, it, expect } from 'vitest';
import { parseConversation } from '../src/lib/conversationParser';
import {
  computeGini,
  classifyBalance,
  detectBursts,
  analyzeTeamHealth,
  formatAnalyticsSummary,
  busiestWeekday,
} from '../src/lib/teamAnalytics';

const REF = new Date(2026, 11, 15, 12, 0, 0); // Tuesday

const TRANSCRIPT = [
  '[9:00 AM] Alex: Deploying the billing service now.',
  '[9:02 AM] Sarah: Is the migration applied yet?',
  '[9:05 AM] Alex: Yes, applied and verified.',
  '[9:06 AM] Sarah: Great. Can you share the rollback plan?',
  '[9:08 AM] Alex: Sharing it in the channel now.',
  '[9:10 AM] Alex: Rollback plan: revert tag v2.3, drain queue, confirm.',
  '[1:30 PM] Jordan: Who owns the customer comms?',
  '[1:40 PM] Maya: I will draft the customer comms email.',
  '[1:42 PM] Jordan: Thanks Maya!',
  '[10:15 PM] Sarah: Late-night check — staging is green.',
  '[10:17 PM] Alex: Thanks for checking.',
].join('\n');

const MESSAGES = parseConversation(TRANSCRIPT, { referenceDate: REF });

describe('teamAnalytics — balance & bursts', () => {
  it('computes Gini coefficients and balance labels', () => {
    expect(computeGini([])).toBe(0);
    expect(computeGini([5, 5, 5, 5])).toBe(0);
    expect(computeGini([10, 0, 0, 0])).toBeCloseTo(0.75, 2);
    expect(computeGini([1, 2, 3, 4])).toBeGreaterThan(0.2);
    expect(classifyBalance(0.1)).toBe('balanced');
    expect(classifyBalance(0.35)).toBe('moderate');
    expect(classifyBalance(0.6)).toBe('concentrated');
  });

  it('detects message burst windows', () => {
    const bursts = detectBursts(MESSAGES, 4, 10);
    expect(bursts.length).toBeGreaterThanOrEqual(1);
    const morning = bursts[0]!;
    expect(morning.messageCount).toBeGreaterThanOrEqual(4);
    expect(morning.participants).toContain('Alex');
    expect(morning.endTimestamp).toBeGreaterThanOrEqual(morning.startTimestamp);
    expect(detectBursts(MESSAGES, 100, 10)).toEqual([]);
    expect(detectBursts([], 4, 10)).toEqual([]);
  });
});

describe('teamAnalytics — health analysis', () => {
  it('returns full analytics for a multi-participant day', () => {
    const analytics = analyzeTeamHealth(MESSAGES, { workdayStartHour: 9, workdayEndHour: 18, burstThreshold: 4, burstWindowMinutes: 10 });

    expect(analytics.totals.messages).toBe(MESSAGES.length);
    expect(analytics.totals.humanMessages).toBeGreaterThan(8);
    expect(analytics.totals.participants).toBe(4);
    expect(analytics.participants.length).toBe(4);
    expect(analytics.participants[0]?.messages).toBeGreaterThanOrEqual(analytics.participants[3]?.messages ?? 0);

    const alex = analytics.participants.find((participant) => participant.author === 'Alex');
    expect(alex?.words).toBeGreaterThan(0);
    expect(alex?.share).toBeGreaterThan(0);
    expect(alex?.loadScore).toBeGreaterThan(0);
    expect(alex?.firstMessageAt).not.toBeNull();

    expect(analytics.hourlyHistogram.length).toBe(24);
    expect(analytics.hourlyHistogram[9]?.messages).toBeGreaterThanOrEqual(3);
    expect(analytics.dailyHistogram.length).toBe(1);
    expect(analytics.dailyHistogram[0]?.day).toBe('2026-12-15');

    expect(analytics.participationBalance.gini).toBeGreaterThan(0);
    expect(analytics.participationBalance.topShare).toBeGreaterThan(0.3);
    expect(analytics.responseTimes.sampleSize).toBeGreaterThan(0);
    expect(analytics.afterHours.messages).toBeGreaterThanOrEqual(2);
    expect(analytics.afterHours.share).toBeGreaterThan(0);
    expect(analytics.healthScore).toBeGreaterThanOrEqual(0);
    expect(analytics.healthScore).toBeLessThanOrEqual(100);
    expect(['thriving', 'healthy', 'watch', 'at-risk']).toContain(analytics.healthLabel);
    expect(analytics.recommendations.length).toBeGreaterThanOrEqual(1);
  });

  it('flags after-hours overload and concentration with recommendations', () => {
    const overloadedTranscript = Array.from({ length: 12 }, (_, i) => {
      const minute = i * 5;
      return `[10:${String(minute).padStart(2, '0')} PM] Alex: Late night status update number ${i}`;
    }).join('\n');
    const messages = parseConversation(overloadedTranscript, { referenceDate: REF });
    const analytics = analyzeTeamHealth(messages, { workdayStartHour: 9, workdayEndHour: 18 });
    expect(analytics.afterHours.share).toBe(1);
    expect(analytics.participationBalance.label).toBe('concentrated');
    expect(analytics.recommendations.some((rec) => /after-hours/i.test(rec))).toBe(true);
    expect(analytics.recommendations.some((rec) => /concentrated/i.test(rec))).toBe(true);
  });

  it('handles empty conversations gracefully', () => {
    const empty = analyzeTeamHealth([]);
    expect(empty.totals.messages).toBe(0);
    expect(empty.participants).toEqual([]);
    expect(empty.healthScore).toBe(0);
    expect(empty.healthLabel).toBe('at-risk');
    expect(empty.recommendations.length).toBeGreaterThan(0);
    expect(empty.responseTimes.sampleSize).toBe(0);
  });

  it('formats a readable analytics summary and finds the busiest weekday', () => {
    const analytics = analyzeTeamHealth(MESSAGES, { burstThreshold: 4, burstWindowMinutes: 10 });
    const text = formatAnalyticsSummary(analytics);
    expect(text).toContain('Team health:');
    expect(text).toContain('Recommendations:');
    expect(text).toContain('Participation:');

    const busiest = busiestWeekday(MESSAGES);
    expect(busiest?.label).toBe('Tue');
    expect(busiestWeekday([])).toBeNull();
  });
});
