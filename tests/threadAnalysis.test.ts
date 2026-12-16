import { describe, it, expect } from 'vitest';
import { parseConversation } from '../src/lib/conversationParser';
import {
  percentile,
  computeResponseStats,
  extractResponseLatencies,
  extractThreadKeywords,
  findOpenQuestions,
  groupMessagesIntoThreads,
  analyzeThreads,
  formatDurationMinutes,
  latencySparkline,
} from '../src/lib/threadAnalysis';

const REF = new Date(2026, 11, 15, 12, 0, 0);

describe('threadAnalysis — latency helpers', () => {
  it('computes percentiles with interpolation', () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([5], 90)).toBe(5);
    expect(percentile([1, 2, 3, 4, 5], 50)).toBe(3);
    expect(percentile([1, 2, 3, 4, 5], 90)).toBe(4.6);
    expect(percentile([1, 2, 3], 100)).toBe(3);
  });

  it('computes response stats safely', () => {
    expect(computeResponseStats([])).toEqual({ medianMinutes: null, p90Minutes: null, averageMinutes: null, sampleSize: 0 });
    const stats = computeResponseStats([2, 4, 6, 8]);
    expect(stats.sampleSize).toBe(4);
    expect(stats.medianMinutes).toBe(5);
    expect(stats.averageMinutes).toBe(5);
    expect(stats.p90Minutes).toBe(7.4);
  });

  it('extracts latency only when the author changes', () => {
    const messages = parseConversation(
      [
        '[10:00 AM] Alex: starting the deploy',
        '[10:02 AM] Alex: build is green',
        '[10:05 AM] Sarah: reviewing now',
        '[10:15 AM] Alex: thanks!',
      ].join('\n'),
      { referenceDate: REF }
    );
    expect(extractResponseLatencies(messages)).toEqual([3, 10]);
  });

  it('formats durations and sparklines', () => {
    expect(formatDurationMinutes(null)).toBe('—');
    expect(formatDurationMinutes(0.4)).toBe('<1m');
    expect(formatDurationMinutes(42)).toBe('42m');
    expect(formatDurationMinutes(75)).toBe('1h 15m');
    expect(formatDurationMinutes(60)).toBe('1h');
    expect(formatDurationMinutes(60 * 26)).toBe('1d 2h');
    expect(formatDurationMinutes(60 * 48)).toBe('2d');
    expect(latencySparkline([])).toBe('');
    expect(latencySparkline([1, 4, 8]).length).toBe(3);
  });
});

describe('threadAnalysis — grouping & open questions', () => {
  const transcript = [
    '[10:00 AM] Alex: Deploying the billing service now.',
    '[10:01 AM] Sarah: @Alex is the migration applied?',
    '[10:03 AM] Alex: Yes, migration applied and verified.',
    '[10:04 AM] Sarah: Great — who owns the rollback plan?',
    '[11:10 AM] Jordan: Morning everyone, coffee is ready ☕',
    '[11:12 AM] Maya: Thanks Jordan!',
  ].join('\n');

  const messages = parseConversation(transcript, { referenceDate: REF });

  it('groups messages into threads using inactivity gaps', () => {
    const groups = groupMessagesIntoThreads(messages, 30);
    expect(groups.length).toBe(2);
    expect(groups[0]?.length).toBe(4);
    expect(groups[1]?.length).toBe(2);
  });

  it('extracts keywords from a thread', () => {
    const keywords = extractThreadKeywords(messages.slice(0, 4));
    expect(keywords.length).toBeGreaterThan(0);
    expect(keywords.some((keyword) => /deploy|migration|rollback|billing|verified/.test(keyword))).toBe(true);
  });

  it('finds unanswered questions with waiting time', () => {
    const now = new Date(2026, 11, 15, 10, 34, 0).getTime();
    const open = findOpenQuestions(messages, now);
    const rollbackQuestion = open.find((question) => /rollback plan/i.test(question.text));
    expect(rollbackQuestion).toBeDefined();
    expect(rollbackQuestion?.minutesWaiting).toBe(30);
    expect(open.some((question) => /migration applied/i.test(question.text))).toBe(false);
  });

  it('produces a complete thread analysis', () => {
    const now = new Date(2026, 11, 15, 12, 0, 0).getTime();
    const analysis = analyzeThreads(messages, { gapMinutes: 30, now });
    expect(analysis.totalThreads).toBe(2);
    expect(analysis.threads.length).toBe(2);
    expect(analysis.unresolvedThreadCount).toBeGreaterThanOrEqual(1);
    expect(analysis.openQuestions.length).toBeGreaterThanOrEqual(1);
    expect(analysis.responseStats.sampleSize).toBeGreaterThan(0);

    const biggest = analysis.threads[0]!;
    expect(biggest.messageCount).toBeGreaterThanOrEqual(biggest.replyCount);
    expect(biggest.participants).toContain('Alex');
    expect(biggest.keywords.length).toBeGreaterThan(0);
    expect(biggest.activityScore).toBeGreaterThan(0);
    expect(biggest.isUnresolved).toBe(true);
  });

  it('respects maxThreads and handles empty input', () => {
    const limited = analyzeThreads(messages, { maxThreads: 1 });
    expect(limited.threads.length).toBe(1);
    expect(limited.totalThreads).toBe(2);

    const empty = analyzeThreads([]);
    expect(empty.threads).toEqual([]);
    expect(empty.openQuestions).toEqual([]);
    expect(empty.responseStats.sampleSize).toBe(0);
  });
});
