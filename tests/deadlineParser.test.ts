import { describe, it, expect } from 'vitest';
import {
  extractClockTime,
  parseDeadlineText,
  formatDeadlineLabel,
  findDeadlines,
  summarizeDeadlines,
  describeCountdown,
} from '../src/lib/deadlineParser';

// Tuesday, 15 December 2026, 10:00 local time
const NOW = new Date(2026, 11, 15, 10, 0, 0);

describe('deadlineParser — clock & relative expressions', () => {
  it('extracts clock times in several formats', () => {
    expect(extractClockTime('review before 4:00 PM today')).toEqual({ hours: 16, minutes: 0, matched: 'before 4:00 PM' });
    expect(extractClockTime('ship at 9am')).toEqual({ hours: 9, minutes: 0, matched: 'at 9am' });
    expect(extractClockTime('sync at 17:30 sharp')).toEqual({ hours: 17, minutes: 30, matched: 'at 17:30' });
    expect(extractClockTime('no time here')).toBeNull();
  });

  it('parses "today", "tonight", "tomorrow" with optional clock time', () => {
    const today = parseDeadlineText('before 4:00 PM today', NOW);
    expect(today.dueAt).toBe(new Date(2026, 11, 15, 16, 0, 0).getTime());
    expect(today.hasTime).toBe(true);
    expect(today.relativeDays).toBe(0);
    expect(today.urgency).toBe('urgent');
    expect(today.confidence).toBeGreaterThan(0.85);

    const tonight = parseDeadlineText('tonight', NOW);
    expect(tonight.dueAt).toBe(new Date(2026, 11, 15, 20, 0, 0).getTime());

    const tomorrow = parseDeadlineText('tomorrow', NOW);
    expect(tomorrow.dueAt).toBe(new Date(2026, 11, 16, 17, 0, 0).getTime());
    expect(tomorrow.relativeDays).toBe(1);
    expect(tomorrow.urgency).toBe('upcoming');
  });

  it('parses EOD/COB and ASAP', () => {
    const eod = parseDeadlineText('please send by EOD', NOW);
    expect(eod.dueAt).toBe(new Date(2026, 11, 15, 18, 0, 0).getTime());
    expect(eod.hasTime).toBe(true);

    const asap = parseDeadlineText('fix this ASAP', NOW);
    expect(asap.dueAt).toBe(NOW.getTime());
    expect(asap.urgency).toBe('urgent');
  });

  it('parses "in N units" expressions', () => {
    const inTwoHours = parseDeadlineText('follow up in 2 hours', NOW);
    expect(inTwoHours.dueAt).toBe(NOW.getTime() + 2 * 3_600_000);
    expect(inTwoHours.hoursUntil).toBe(2);
    expect(inTwoHours.urgency).toBe('urgent');

    const inThreeDays = parseDeadlineText('in 3 days', NOW);
    expect(inThreeDays.dueAt).toBe(NOW.getTime() + 3 * 86_400_000);
    expect(inThreeDays.urgency).toBe('flexible');
  });

  it('parses ISO, slash and named-month dates', () => {
    const iso = parseDeadlineText('deadline 2026-12-18T14:30', NOW);
    expect(iso.dueAt).toBe(new Date(2026, 11, 18, 14, 30, 0, 0).getTime());
    expect(iso.confidence).toBeGreaterThan(0.9);

    const isoDateOnly = parseDeadlineText('due 2026-12-20', NOW);
    expect(isoDateOnly.dueAt).toBe(new Date(2026, 11, 20, 17, 0, 0).getTime());

    const monthFirst = parseDeadlineText('by Dec 18 at 4pm', NOW);
    expect(monthFirst.dueAt).toBe(new Date(2026, 11, 18, 16, 0, 0).getTime());

    const dayFirst = parseDeadlineText('before 22 December 9:30 AM', NOW);
    expect(dayFirst.dueAt).toBe(new Date(2026, 11, 22, 9, 30, 0, 0).getTime());

    const slash = parseDeadlineText('due 12/18', NOW);
    expect(slash.dueAt).toBe(new Date(2026, 11, 18, 17, 0, 0).getTime());
  });

  it('rolls a past month/day into next year', () => {
    const rolled = parseDeadlineText('by Jan 5', NOW);
    expect(new Date(rolled.dueAt ?? 0).getFullYear()).toBe(2027);
    expect(rolled.urgency).toBe('flexible');
  });

  it('parses weekdays and next week', () => {
    // NOW is Tuesday Dec 15, 2026. Upcoming Friday is Dec 18.
    const friday = parseDeadlineText('by Friday 3pm', NOW);
    expect(friday.dueAt).toBe(new Date(2026, 11, 18, 15, 0, 0).getTime());

    const tuesday = parseDeadlineText('on Tuesday', NOW);
    expect(tuesday.dueAt).toBe(new Date(2026, 11, 22, 17, 0, 0).getTime());

    const nextWeek = parseDeadlineText('sometime next week', NOW);
    expect(nextWeek.dueAt).not.toBeNull();
    expect(nextWeek.urgency).toBe('flexible');
  });

  it('returns unknown for text without a date', () => {
    const none = parseDeadlineText('just discussing options', NOW);
    expect(none.dueAt).toBeNull();
    expect(none.urgency).toBe('unknown');
    expect(none.label).toBe('No concrete date');
  });

  it('marks past dates as overdue', () => {
    const overdue = parseDeadlineText('yesterday', NOW);
    expect(overdue.urgency).toBe('overdue');
    expect(overdue.hoursUntil).toBeLessThan(0);
  });
});

describe('deadlineParser — scanning & summaries', () => {
  it('formats relative deadline labels', () => {
    expect(formatDeadlineLabel(new Date(2026, 11, 15, 16, 5, 0), NOW)).toBe('Today 16:05');
    expect(formatDeadlineLabel(new Date(2026, 11, 16, 9, 0, 0), NOW)).toBe('Tomorrow 09:00');
    expect(formatDeadlineLabel(new Date(2026, 11, 14, 9, 0, 0), NOW)).toBe('Yesterday 09:00');
    expect(formatDeadlineLabel(new Date(2026, 11, 18, 14, 0, 0), NOW)).toContain('Dec 18');
    expect(formatDeadlineLabel(new Date(2027, 0, 4, 9, 0, 0), NOW)).toBe('Jan 4, 2027 09:00');
  });

  it('finds multiple deadlines inside a paragraph', () => {
    const text =
      'Please review PR 402 before 4:00 PM today. The migration must be done by EOD. ' +
      'We will announce the release on Dec 20 at 10am. No deadline in this sentence.';
    const deadlines = findDeadlines(text, NOW);
    expect(deadlines.length).toBe(3);
    expect(deadlines[0]?.dueAt).toBe(new Date(2026, 11, 15, 16, 0, 0).getTime());
    expect(findDeadlines('', NOW)).toEqual([]);
  });

  it('summarises buckets and finds the next deadline', () => {
    const deadlines = findDeadlines(
      'Overdue item from yesterday. Urgent fix before 12:00 PM today. Release on Dec 18 at 4pm. Long-term audit on Jan 20.',
      NOW
    );
    const summary = summarizeDeadlines(deadlines);
    expect(summary.total).toBe(deadlines.length);
    expect(summary.overdue).toBe(1);
    expect(summary.urgent).toBe(1);
    expect(summary.flexible).toBeGreaterThanOrEqual(1);
    expect(summary.next?.dueAt).toBe(new Date(2026, 11, 15, 12, 0, 0).getTime());
    expect(summary.overdue + summary.urgent + summary.upcoming + summary.flexible + summary.unknown).toBe(summary.total);
  });

  it('describes countdowns', () => {
    const now = NOW.getTime();
    expect(describeCountdown(null, now)).toBe('No due date');
    expect(describeCountdown(now + 2 * 3_600_000 + 15 * 60_000, now)).toBe('in 2h 15m');
    expect(describeCountdown(now - 3 * 3_600_000, now)).toBe('3h overdue');
    expect(describeCountdown(now + 26 * 3_600_000, now)).toBe('in 1d 2h');
  });
});
