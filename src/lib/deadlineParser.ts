/**
 * deadlineParser.ts — Natural-language deadline extraction for CatchUp.
 *
 * Converts phrases like "before 4:00 PM today", "by EOD", "tomorrow at 9am",
 * "next Friday" or "in 2 hours" into concrete timestamps. All calculations are
 * relative to an injectable `now` so behaviour is deterministic in tests.
 */

import { parseClockTime } from './conversationParser';

export type DeadlineUrgency = 'overdue' | 'urgent' | 'upcoming' | 'flexible' | 'unknown';

export interface ParsedDeadline {
  raw: string;
  phrase: string;
  label: string;
  dueAt: number | null;
  hasTime: boolean;
  relativeDays: number | null;
  confidence: number;
  urgency: DeadlineUrgency;
  hoursUntil: number | null;
}

export interface DeadlineSummary {
  total: number;
  overdue: number;
  urgent: number;
  upcoming: number;
  flexible: number;
  unknown: number;
  next: ParsedDeadline | null;
}

export interface DeadlineParseOptions {
  /** Hour of day assumed when a date is given without a time (24h clock). */
  defaultHour?: number;
  /** Minute used with `defaultHour`. */
  defaultMinute?: number;
  /** Consider "tonight" as this hour. */
  tonightHour?: number;
}

const HOUR = 3_600_000;
const DAY = 86_400_000;

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const TRIGGER_PATTERN =
  /\b(by|before|until|due|deadline|no later than|at the latest|eod|cob|end of day|today|tonight|tomorrow|yesterday|asap|immediately|next\s+(?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|this\s+(?:week|morning|afternoon|evening)|in\s+\d+\s+(?:minute|hour|day|week)s?|on\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i;

function startOfDay(timestamp: number): Date {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  return date;
}

function atTime(dayStart: Date, hours: number, minutes: number): Date {
  const result = new Date(dayStart.getTime());
  result.setHours(hours, minutes, 0, 0);
  return result;
}

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Extracts an explicit clock time from text. Returns null when none exists.
 * "4pm", "4:30 PM", "at 17:30", "before 9 am" are all recognised.
 */
export function extractClockTime(text: string): { hours: number; minutes: number; matched: string } | null {
  const withMeridiem = text.match(/\b(?:at|by|before|until|around)?\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)\.?)\b/i);
  if (withMeridiem?.[1]) {
    const parsed = parseClockTime(withMeridiem[1]);
    if (parsed) return { ...parsed, matched: withMeridiem[0].trim() };
  }
  const twentyFour = text.match(/\b(?:at|by|before|until)\s+(\d{1,2}):(\d{2})\b/i);
  if (twentyFour?.[1] && twentyFour[2]) {
    const hours = Number(twentyFour[1]);
    const minutes = Number(twentyFour[2]);
    if (hours >= 0 && hours <= 23 && minutes >= 0 && minutes <= 59) {
      return { hours, minutes, matched: twentyFour[0].trim() };
    }
  }
  return null;
}

/**
 * Parses a single deadline phrase relative to `now`.
 */
export function parseDeadlineText(
  input: string,
  now: Date = new Date(),
  options: DeadlineParseOptions = {}
): ParsedDeadline {
  const defaultHour = options.defaultHour ?? 17;
  const defaultMinute = options.defaultMinute ?? 0;
  const tonightHour = options.tonightHour ?? 20;
  const raw = input.trim();
  const text = raw.toLowerCase();
  const nowMs = now.getTime();
  const todayStart = startOfDay(nowMs);
  const clock = extractClockTime(raw);

  let due: Date | null = null;
  let hasExplicitTime = clock !== null;
  let confidence = 0.5;

  const finish = (phrase: string): ParsedDeadline => {
    if (due === null) {
      return {
        raw,
        phrase,
        label: 'No concrete date',
        dueAt: null,
        hasTime: false,
        relativeDays: null,
        confidence: round(confidence, 2),
        urgency: 'unknown',
        hoursUntil: null,
      };
    }
    const dueAt = due.getTime();
    const hoursUntil = round((dueAt - nowMs) / HOUR, 2);
    const relativeDays = Math.round((startOfDay(dueAt).getTime() - todayStart.getTime()) / DAY);
    const urgency: DeadlineUrgency =
      dueAt < nowMs ? 'overdue' : hoursUntil <= 6 ? 'urgent' : hoursUntil <= 48 ? 'upcoming' : 'flexible';
    return {
      raw,
      phrase,
      label: formatDeadlineLabel(due, now),
      dueAt,
      hasTime: hasExplicitTime,
      relativeDays,
      confidence: round(confidence, 2),
      urgency,
      hoursUntil,
    };
  };

  // 1. ASAP / immediately
  const asap = text.match(/\b(asap|immediately|right away|right now)\b/);
  if (asap && !/\b(by|before|until|at)\b/.test(text)) {
    due = new Date(nowMs);
    hasExplicitTime = true;
    confidence = 0.7;
    return finish(asap[0]);
  }

  // 2. Explicit "in N units"
  const inMatch = text.match(/\bin\s+(\d+|an?|one|two|three|four|five|ten)\s+(minutes?|mins?|hours?|hrs?|days?|weeks?)\b/);
  if (inMatch?.[1] && inMatch[2]) {
    const wordNumbers: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10 };
    const amount = /^\d+$/.test(inMatch[1]) ? Number(inMatch[1]) : wordNumbers[inMatch[1]] ?? 1;
    const unit = inMatch[2];
    const ms = /min/.test(unit) ? 60_000 : /hour|hr/.test(unit) ? HOUR : /week/.test(unit) ? 7 * DAY : DAY;
    due = new Date(nowMs + amount * ms);
    hasExplicitTime = /min|hour|hr/.test(unit);
    confidence = 0.88;
    return finish(inMatch[0]);
  }

  // 3. ISO or numeric dates (2026-12-18, 12/18/2026, 18/12)
  const isoMatch = raw.match(/\b(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2}))?/);
  if (isoMatch?.[1] && isoMatch[2] && isoMatch[3]) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]) - 1;
    const day = Number(isoMatch[3]);
    if (isoMatch[4] && isoMatch[5]) {
      due = new Date(year, month, day, Number(isoMatch[4]), Number(isoMatch[5]), 0, 0);
      hasExplicitTime = true;
    } else {
      const time = clock ?? { hours: defaultHour, minutes: defaultMinute };
      due = new Date(year, month, day, time.hours, time.minutes, 0, 0);
    }
    confidence = 0.97;
    return finish(isoMatch[0]);
  }

  // 4. Named month: "Dec 18", "December 18 at 4pm", "18 Dec"
  const monthFirst = text.match(
    /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(\d{4}))?\b/
  );
  const dayFirst = text.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\b\.?(?:\s*,?\s*(\d{4}))?/
  );
  if (dayFirst?.[1] && dayFirst[2]) {
    const month = MONTHS[dayFirst[2]];
    const day = Number(dayFirst[1]);
    const explicitYear = dayFirst[3] ? Number(dayFirst[3]) : null;
    if (month !== undefined && day >= 1 && day <= 31) {
      const time = clock ?? { hours: defaultHour, minutes: defaultMinute };
      let year = explicitYear ?? now.getFullYear();
      let candidate = new Date(year, month, day, time.hours, time.minutes, 0, 0);
      if (!explicitYear && candidate.getTime() < todayStart.getTime() - 7 * DAY) {
        year += 1;
        candidate = new Date(year, month, day, time.hours, time.minutes, 0, 0);
      }
      due = candidate;
      confidence = hasExplicitTime ? 0.9 : 0.8;
      return finish(dayFirst[0]);
    }
  }
  if (monthFirst?.[1] && monthFirst[2] && !/^\d{1,2}:/.test(raw.slice((monthFirst.index ?? 0) + monthFirst[0].lastIndexOf(monthFirst[2])))) {
    const month = MONTHS[monthFirst[1]];
    const day = Number(monthFirst[2]);
    const explicitYear = monthFirst[3] ? Number(monthFirst[3]) : null;
    if (month !== undefined && day >= 1 && day <= 31) {
      const time = clock ?? { hours: defaultHour, minutes: defaultMinute };
      let year = explicitYear ?? now.getFullYear();
      let candidate = new Date(year, month, day, time.hours, time.minutes, 0, 0);
      if (!explicitYear && candidate.getTime() < todayStart.getTime() - 7 * DAY) {
        year += 1;
        candidate = new Date(year, month, day, time.hours, time.minutes, 0, 0);
      }
      due = candidate;
      confidence = hasExplicitTime ? 0.92 : 0.82;
      return finish(monthFirst[0]);
    }
  }

  // 5. Slash dates "12/18" or "12/18/2026"
  const slash = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (slash?.[1] && slash[2]) {
    const first = Number(slash[1]);
    const second = Number(slash[2]);
    // Prefer MM/DD; if first > 12 treat as DD/MM.
    const month = first > 12 ? second - 1 : first - 1;
    const day = first > 12 ? first : second;
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      let year = slash[3] ? Number(slash[3]) : now.getFullYear();
      if (year < 100) year += 2000;
      const time = clock ?? { hours: defaultHour, minutes: defaultMinute };
      let candidate = new Date(year, month, day, time.hours, time.minutes, 0, 0);
      if (!slash[3] && candidate.getTime() < todayStart.getTime()) {
        candidate = new Date(year + 1, month, day, time.hours, time.minutes, 0, 0);
      }
      due = candidate;
      confidence = hasExplicitTime ? 0.86 : 0.74;
      return finish(slash[0]);
    }
  }

  // 6. Relative day words
  const relativeDay = text.match(/\b(today|tonight|tomorrow|yesterday)\b/);
  if (relativeDay?.[1]) {
    const word = relativeDay[1];
    let dayOffset = 0;
    if (word === 'tomorrow') dayOffset = 1;
    if (word === 'yesterday') dayOffset = -1;
    const dayStart = new Date(todayStart.getTime() + dayOffset * DAY);
    const fallbackHour = word === 'tonight' ? tonightHour : defaultHour;
    due = clock ? atTime(dayStart, clock.hours, clock.minutes) : atTime(dayStart, fallbackHour, defaultMinute);
    confidence = clock ? 0.93 : 0.85;
    return finish(relativeDay[0]);
  }

  // 7. EOD / COB
  const eod = text.match(/\b(eod|cob|end\s+of\s+day|close\s+of\s+business)\b/);
  if (eod) {
    due = atTime(todayStart, 18, 0);
    hasExplicitTime = true;
    confidence = 0.84;
    return finish(eod[0]);
  }

  // 8. Weekday references ("Friday", "next Monday", "this Friday")
  const weekdayMatch = text.match(/\b(?:(next|this|coming)\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)\b/);
  if (weekdayMatch?.[2]) {
    const targetDay = WEEKDAYS[weekdayMatch[2]];
    if (targetDay !== undefined) {
      const currentDay = now.getDay();
      let delta = (targetDay - currentDay + 7) % 7;
      const modifier = weekdayMatch[1];
      if (modifier === 'next') {
        delta = delta === 0 ? 7 : delta + 7;
        // "next Friday" spoken mid-week usually means the upcoming Friday + 7 only
        // when the day has not passed; keep simple: strictly the following week.
        if (delta > 7) delta = ((targetDay - currentDay + 7) % 7) + 7;
      } else if (delta === 0) {
        delta = 7;
      }
      const dayStart = new Date(todayStart.getTime() + delta * DAY);
      if (modifier === 'next' && delta <= 7 && delta !== 7 && ((targetDay - currentDay + 7) % 7) !== 0) {
        // "next <weekday>" on Tue for Friday => following week's Friday (delta = base + 7)
        if (delta < 7) delta += 7;
      }
      const dueDay = new Date(todayStart.getTime() + delta * DAY);
      void dayStart;
      const time = clock ?? { hours: defaultHour, minutes: defaultMinute };
      due = atTime(dueDay, time.hours, time.minutes);
      confidence = modifier === 'next' ? 0.72 : 0.8;
      return finish(weekdayMatch[0]);
    }
  }

  // 9. "next week" / "this week"
  const weekMatch = text.match(/\b(next|this|coming)\s+week\b/);
  if (weekMatch?.[1]) {
    const daysAhead = weekMatch[1] === 'next' ? ((8 - now.getDay()) % 7 || 7) : ((5 - now.getDay() + 7) % 7);
    const dueDay = new Date(todayStart.getTime() + daysAhead * DAY);
    const time = clock ?? { hours: defaultHour, minutes: defaultMinute };
    due = atTime(dueDay, time.hours, time.minutes);
    confidence = 0.62;
    return finish(weekMatch[0]);
  }

  // 10. Time only ("by 4 PM", "before 16:00")
  if (clock) {
    due = atTime(todayStart, clock.hours, clock.minutes);
    if (due.getTime() < nowMs - 5 * 60_000) {
      // A bare time earlier than "now" is interpreted as tomorrow.
      due = new Date(due.getTime() + DAY);
    }
    confidence = 0.76;
    return finish(clock.matched);
  }

  return finish('');
}

/**
 * Formats a due date into a compact human label relative to `now`.
 */
export function formatDeadlineLabel(due: Date, now: Date): string {
  const today = startOfDay(now.getTime());
  const dueDay = startOfDay(due.getTime());
  const dayDelta = Math.round((dueDay.getTime() - today.getTime()) / DAY);
  const hours = String(due.getHours()).padStart(2, '0');
  const minutes = String(due.getMinutes()).padStart(2, '0');
  const timePart = `${hours}:${minutes}`;
  if (dayDelta === 0) return `Today ${timePart}`;
  if (dayDelta === 1) return `Tomorrow ${timePart}`;
  if (dayDelta === -1) return `Yesterday ${timePart}`;
  const weekday = due.toLocaleDateString('en-US', { weekday: 'short' });
  const month = due.toLocaleDateString('en-US', { month: 'short' });
  const sameYear = due.getFullYear() === now.getFullYear();
  return sameYear
    ? `${weekday}, ${month} ${due.getDate()} ${timePart}`
    : `${month} ${due.getDate()}, ${due.getFullYear()} ${timePart}`;
}

/**
 * Scans arbitrary text (for example an action item description) and extracts
 * every sentence that carries at least one concrete deadline.
 */
export function findDeadlines(
  text: string,
  now: Date = new Date(),
  options: DeadlineParseOptions = {}
): ParsedDeadline[] {
  if (!text.trim()) return [];
  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);

  const results: ParsedDeadline[] = [];
  const seen = new Set<string>();
  for (const sentence of sentences) {
    if (!TRIGGER_PATTERN.test(sentence) && !extractClockTime(sentence)) continue;
    const parsed = parseDeadlineText(sentence, now, options);
    if (parsed.dueAt === null) continue;
    const key = `${parsed.dueAt}:${parsed.phrase.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push(parsed);
  }
  return results.sort((a, b) => (a.dueAt ?? 0) - (b.dueAt ?? 0));
}

/**
 * Summarises a list of parsed deadlines by urgency bucket and finds the next due.
 */
export function summarizeDeadlines(deadlines: ParsedDeadline[]): DeadlineSummary {
  const summary: DeadlineSummary = {
    total: deadlines.length,
    overdue: 0,
    urgent: 0,
    upcoming: 0,
    flexible: 0,
    unknown: 0,
    next: null,
  };
  for (const deadline of deadlines) {
    summary[deadline.urgency] += 1;
    if (deadline.dueAt !== null && deadline.urgency !== 'overdue') {
      if (summary.next === null || (summary.next.dueAt ?? Infinity) > deadline.dueAt) {
        summary.next = deadline;
      }
    }
  }
  return summary;
}

/**
 * Human-friendly relative countdown ("in 2h 15m", "3h overdue").
 */
export function describeCountdown(dueAt: number | null, now: number = Date.now()): string {
  if (dueAt === null) return 'No due date';
  const diffMs = dueAt - now;
  const absMinutes = Math.round(Math.abs(diffMs) / 60_000);
  const days = Math.floor(absMinutes / 1440);
  const hours = Math.floor((absMinutes % 1440) / 60);
  const minutes = absMinutes % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (parts.length === 0 || (days === 0 && minutes > 0)) parts.push(`${minutes}m`);
  const label = parts.join(' ');
  return diffMs >= 0 ? `in ${label}` : `${label} overdue`;
}
