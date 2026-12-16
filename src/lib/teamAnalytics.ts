/**
 * teamAnalytics.ts — Team health, participation and responsiveness analytics.
 *
 * Pure functions that turn a normalized message stream into actionable
 * organisational signals: participation balance (Gini), response latency
 * percentiles, after-hours load, activity bursts and a 0–100 health score with
 * concrete recommendations.
 */

import { isQuestionText, type ParsedMessage } from './conversationParser';
import { computeResponseStats, percentile } from './threadAnalysis';

export interface ParticipantMetrics {
  author: string;
  messages: number;
  share: number;
  words: number;
  averageWords: number;
  questions: number;
  answersGiven: number;
  mentionsSent: number;
  afterHoursMessages: number;
  responseMedianMinutes: number | null;
  firstMessageAt: number | null;
  lastMessageAt: number | null;
  loadScore: number;
}

export interface HourBucket {
  hour: number;
  messages: number;
}

export interface DayBucket {
  day: string;
  messages: number;
}

export interface BurstWindow {
  startTimestamp: number;
  endTimestamp: number;
  messageCount: number;
  participants: string[];
}

export interface TeamAnalyticsOptions {
  workdayStartHour?: number;
  workdayEndHour?: number;
  burstThreshold?: number;
  burstWindowMinutes?: number;
  now?: number;
}

export type BalanceLabel = 'balanced' | 'moderate' | 'concentrated';

export interface TeamAnalytics {
  totals: {
    messages: number;
    humanMessages: number;
    systemMessages: number;
    participants: number;
    words: number;
    questions: number;
    averageWordsPerMessage: number;
  };
  participants: ParticipantMetrics[];
  participationBalance: {
    gini: number;
    topShare: number;
    label: BalanceLabel;
  };
  responseTimes: {
    medianMinutes: number | null;
    p90Minutes: number | null;
    averageMinutes: number | null;
    sampleSize: number;
  };
  afterHours: {
    messages: number;
    share: number;
  };
  hourlyHistogram: HourBucket[];
  dailyHistogram: DayBucket[];
  bursts: BurstWindow[];
  healthScore: number;
  healthLabel: 'thriving' | 'healthy' | 'watch' | 'at-risk';
  recommendations: string[];
}

const MINUTE = 60_000;
const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Gini coefficient for a list of non-negative values (0 = perfectly equal,
 * 1 = one person holds everything). Uses the sorted-sum formula.
 */
export function computeGini(values: number[]): number {
  const clean = values.filter((value) => Number.isFinite(value) && value >= 0).sort((a, b) => a - b);
  const n = clean.length;
  if (n === 0) return 0;
  const sum = clean.reduce((total, value) => total + value, 0);
  if (sum === 0) return 0;
  if (n === 1) return 1;
  let weighted = 0;
  clean.forEach((value, index) => {
    weighted += (2 * (index + 1) - n - 1) * value;
  });
  return Math.max(0, Math.min(1, round(weighted / (n * sum), 4)));
}

export function classifyBalance(gini: number): BalanceLabel {
  if (gini <= 0.25) return 'balanced';
  if (gini <= 0.45) return 'moderate';
  return 'concentrated';
}

function isAfterHours(timestamp: number, startHour: number, endHour: number): boolean {
  const day = new Date(timestamp).getDay();
  if (day === 0 || day === 6) return true;
  const hour = new Date(timestamp).getHours();
  return hour < startHour || hour >= endHour;
}

/**
 * Detects message bursts: sliding windows of `windowMinutes` that contain at
 * least `burstThreshold` messages. Overlapping hot windows are merged into
 * non-overlapping intervals so the output reads like an incident timeline.
 */
export function detectBursts(
  messages: ParsedMessage[],
  burstThreshold: number = 4,
  windowMinutes: number = 5
): BurstWindow[] {
  const timed = messages
    .filter((message) => message.timestamp !== null && !message.isSystem)
    .map((message) => ({ timestamp: message.timestamp as number, author: message.author }))
    .sort((a, b) => a.timestamp - b.timestamp);

  if (timed.length === 0 || burstThreshold <= 0) return [];
  const windowMs = Math.max(1, windowMinutes) * MINUTE;
  const windows: BurstWindow[] = [];
  let left = 0;

  for (let right = 0; right < timed.length; right += 1) {
    const rightEntry = timed[right];
    if (!rightEntry) continue;
    while (rightEntry.timestamp - (timed[left]?.timestamp ?? 0) > windowMs) left += 1;
    const count = right - left + 1;
    if (count >= burstThreshold) {
      const startTimestamp = timed[left]?.timestamp ?? rightEntry.timestamp;
      const windowEnd = rightEntry.timestamp;
      const participants = [...new Set(timed.slice(left, right + 1).map((entry) => entry.author))];
      const last = windows[windows.length - 1];
      if (last && startTimestamp <= last.endTimestamp) {
        last.endTimestamp = Math.max(last.endTimestamp, windowEnd);
        last.messageCount = Math.max(last.messageCount, count);
        last.participants = [...new Set([...last.participants, ...participants])];
      } else {
        windows.push({ startTimestamp, endTimestamp: windowEnd, messageCount: count, participants });
      }
    }
  }

  return windows;
}

interface PendingLatency {
  askTimestamp: number;
  asker: string;
}

/**
 * Full analytics pipeline for a conversation or a day's worth of channels.
 */
export function analyzeTeamHealth(
  messages: ParsedMessage[],
  options: TeamAnalyticsOptions = {}
): TeamAnalytics {
  const workdayStartHour = options.workdayStartHour ?? 9;
  const workdayEndHour = options.workdayEndHour ?? 18;
  const burstThreshold = options.burstThreshold ?? 4;
  const burstWindowMinutes = options.burstWindowMinutes ?? 5;

  const human = messages.filter((message) => !message.isSystem);
  const participantsSet = new Set(human.map((message) => message.author));

  // Hourly histogram (0–23) and daily histogram keyed by ISO date.
  const hourlyCounts = new Array<number>(24).fill(0);
  const dailyCounts = new Map<string, number>();
  for (const message of messages) {
    if (message.timestamp === null) continue;
    const date = new Date(message.timestamp);
    const hour = date.getHours();
    hourlyCounts[hour] = (hourlyCounts[hour] ?? 0) + 1;
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    dailyCounts.set(key, (dailyCounts.get(key) ?? 0) + 1);
  }

  const hourlyHistogram: HourBucket[] = hourlyCounts.map((count, hour) => ({ hour, messages: count }));
  const dailyHistogram: DayBucket[] = [...dailyCounts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, count]) => ({ day, messages: count }));

  // Participation balance.
  const messageCounts = [...participantsSet].map(
    (author) => human.filter((message) => message.author === author).length
  );
  const gini = computeGini(messageCounts);
  const totalHuman = Math.max(1, human.length);
  const topCount = messageCounts.length > 0 ? Math.max(...messageCounts) : 0;
  const topShare = round(topCount / totalHuman, 3);

  // Response latencies: time from a question to the next message by someone else.
  const latencies: number[] = [];
  const pending: PendingLatency[] = [];
  const perAuthorLatencies = new Map<string, number[]>();
  const answersByAuthor = new Map<string, number>();

  for (const message of human) {
    if (message.timestamp !== null) {
      // Resolve pending questions asked by other authors.
      for (let i = pending.length - 1; i >= 0; i -= 1) {
        const item = pending[i];
        if (!item || item.asker === message.author) continue;
        const delta = (message.timestamp - item.askTimestamp) / MINUTE;
        if (delta >= 0) {
          latencies.push(delta);
          const list = perAuthorLatencies.get(message.author) ?? [];
          list.push(delta);
          perAuthorLatencies.set(message.author, list);
          answersByAuthor.set(message.author, (answersByAuthor.get(message.author) ?? 0) + 1);
        }
        pending.splice(i, 1);
      }

      if (isQuestionText(message.text)) {
        pending.push({ askTimestamp: message.timestamp, asker: message.author });
      }
    }
  }

  // Even without explicit questions, consecutive author changes measure responsiveness.
  for (let i = 1; i < human.length; i += 1) {
    const previous = human[i - 1];
    const current = human[i];
    if (!previous || !current) continue;
    if (previous.author === current.author) continue;
    if (previous.timestamp === null || current.timestamp === null) continue;
    const delta = (current.timestamp - previous.timestamp) / MINUTE;
    if (delta >= 0) {
      const list = perAuthorLatencies.get(current.author) ?? [];
      if (list.length < 50) list.push(delta);
      perAuthorLatencies.set(current.author, list);
    }
  }

  const responseTimes = computeResponseStats(latencies.length > 0 ? latencies : human.flatMap((_, i) => {
    const current = human[i];
    const previous = i > 0 ? human[i - 1] : undefined;
    if (!current || !previous || previous.author === current.author) return [];
    if (current.timestamp === null || previous.timestamp === null) return [];
    const delta = (current.timestamp - previous.timestamp) / MINUTE;
    return delta >= 0 ? [delta] : [];
  }));

  // After-hours load.
  let afterHoursCount = 0;
  const afterHoursByAuthor = new Map<string, number>();
  for (const message of messages) {
    if (message.isSystem || message.timestamp === null) continue;
    if (isAfterHours(message.timestamp, workdayStartHour, workdayEndHour)) {
      afterHoursCount += 1;
      afterHoursByAuthor.set(message.author, (afterHoursByAuthor.get(message.author) ?? 0) + 1);
    }
  }
  const afterHoursShare = human.length > 0 ? round(afterHoursCount / human.length, 3) : 0;

  // Participant-level metrics.
  const participants: ParticipantMetrics[] = [...participantsSet]
    .map((author) => {
      const own = human.filter((message) => message.author === author);
      const timestamps = own
        .map((message) => message.timestamp)
        .filter((value): value is number => value !== null);
      const words = own.reduce((sum, message) => sum + message.wordCount, 0);
      const questions = own.filter((message) => isQuestionText(message.text)).length;
      const authorLatencies = perAuthorLatencies.get(author) ?? [];
      const responseMedianMinutes = percentile(authorLatencies, 50);
      const afterHoursMessages = afterHoursByAuthor.get(author) ?? 0;

      // Load score blends volume share with after-hours pressure (0–100).
      const loadScore = Math.min(
        100,
        Math.round((own.length / totalHuman) * 60 + (own.length > 0 ? afterHoursMessages / own.length : 0) * 25 + Math.min(questions, 5) * 3)
      );

      return {
        author,
        messages: own.length,
        share: round(own.length / totalHuman, 3),
        words,
        averageWords: own.length > 0 ? round(words / own.length, 1) : 0,
        questions,
        answersGiven: answersByAuthor.get(author) ?? 0,
        mentionsSent: own.reduce((sum, message) => sum + message.mentions.length, 0),
        afterHoursMessages,
        responseMedianMinutes,
        firstMessageAt: timestamps.length > 0 ? Math.min(...timestamps) : null,
        lastMessageAt: timestamps.length > 0 ? Math.max(...timestamps) : null,
        loadScore,
      };
    })
    .sort((a, b) => b.messages - a.messages || a.author.localeCompare(b.author));

  const bursts = detectBursts(messages, burstThreshold, burstWindowMinutes);

  // Health score (0–100): start neutral, reward fast responses and balanced
  // participation, penalise after-hours overload and extreme concentration.
  let healthScore = 70;
  if (responseTimes.medianMinutes !== null) {
    if (responseTimes.medianMinutes <= 15) healthScore += 12;
    else if (responseTimes.medianMinutes <= 60) healthScore += 5;
    else if (responseTimes.medianMinutes > 240) healthScore -= 10;
  }
  const balance = classifyBalance(gini);
  if (balance === 'balanced') healthScore += 10;
  else if (balance === 'concentrated') healthScore -= 12;
  if (afterHoursShare <= 0.1) healthScore += 6;
  else if (afterHoursShare >= 0.35) healthScore -= 14;
  if (participantsSet.size >= 4) healthScore += 4;
  if (human.length === 0) healthScore = 0;
  healthScore = Math.max(0, Math.min(100, Math.round(healthScore)));

  const healthLabel: TeamAnalytics['healthLabel'] =
    healthScore >= 85 ? 'thriving' : healthScore >= 65 ? 'healthy' : healthScore >= 45 ? 'watch' : 'at-risk';

  // Recommendations are generated from the strongest risk signals first.
  const recommendations: string[] = [];
  if (afterHoursShare >= 0.25) {
    recommendations.push(
      `${Math.round(afterHoursShare * 100)}% of messages arrive outside ${workdayStartHour}:00–${workdayEndHour}:00 — consider a written after-hours escalation policy.`
    );
  }
  if (balance === 'concentrated') {
    recommendations.push(
      `Participation is concentrated (Gini ${gini}); the top contributor sent ${Math.round(topShare * 100)}% of messages. Rotate facilitation or pair on ownership.`
    );
  }
  if (responseTimes.p90Minutes !== null && responseTimes.p90Minutes > 120) {
    recommendations.push('Slow tail responses (p90 over 2 hours) — add explicit owners for open questions and review unanswered items daily.');
  }
  if (bursts.length >= 3) {
    recommendations.push(`${bursts.length} high-intensity bursts detected; capture post-incident notes while context is fresh.`);
  }
  const overloaded = participants.find((participant) => participant.loadScore >= 70);
  if (overloaded) {
    recommendations.push(`${overloaded.author} carries a heavy load score (${overloaded.loadScore}/100) — check for burnout risk and redistribute action items.`);
  }
  if (recommendations.length === 0) {
    recommendations.push('Team communication looks healthy: balanced participation and responsive follow-ups.');
  }

  return {
    totals: {
      messages: messages.length,
      humanMessages: human.length,
      systemMessages: messages.length - human.length,
      participants: participantsSet.size,
      words: human.reduce((sum, message) => sum + message.wordCount, 0),
      questions: human.filter((message) => isQuestionText(message.text)).length,
      averageWordsPerMessage: human.length > 0 ? round(human.reduce((sum, message) => sum + message.wordCount, 0) / human.length, 1) : 0,
    },
    participants,
    participationBalance: { gini, topShare, label: balance },
    responseTimes,
    afterHours: { messages: afterHoursCount, share: afterHoursShare },
    hourlyHistogram,
    dailyHistogram,
    bursts,
    healthScore,
    healthLabel,
    recommendations,
  };
}

/**
 * Compact multi-line textual summary for logs and CLI output.
 */
export function formatAnalyticsSummary(analytics: TeamAnalytics): string {
  const lines: string[] = [];
  lines.push(`Team health: ${analytics.healthLabel.toUpperCase()} (${analytics.healthScore}/100)`);
  lines.push(`Messages: ${analytics.totals.messages} (${analytics.totals.humanMessages} human, ${analytics.totals.participants} participants)`);
  lines.push(
    `Responsiveness: median ${analytics.responseTimes.medianMinutes ?? '—'}m, p90 ${analytics.responseTimes.p90Minutes ?? '—'}m`
  );
  lines.push(`Participation: ${analytics.participationBalance.label} (Gini ${analytics.participationBalance.gini})`);
  lines.push(`After-hours load: ${Math.round(analytics.afterHours.share * 100)}%`);
  if (analytics.bursts.length > 0) lines.push(`Burst windows: ${analytics.bursts.length}`);
  lines.push('Recommendations:');
  for (const recommendation of analytics.recommendations) lines.push(`  - ${recommendation}`);
  return lines.join('\n');
}

/**
 * Returns the busiest weekday label ("Mon", "Tue", ...) based on timestamps.
 */
export function busiestWeekday(messages: ParsedMessage[]): { label: string; messages: number } | null {
  const counts = new Array<number>(7).fill(0);
  for (const message of messages) {
    if (message.timestamp === null || message.isSystem) continue;
    const day = new Date(message.timestamp).getDay();
    counts[day] = (counts[day] ?? 0) + 1;
  }
  let bestDay = -1;
  let bestCount = 0;
  counts.forEach((count, index) => {
    if (count > bestCount) {
      bestCount = count;
      bestDay = index;
    }
  });
  if (bestDay < 0) return null;
  return { label: WEEKDAY_LABELS[bestDay] ?? 'Mon', messages: bestCount };
}
