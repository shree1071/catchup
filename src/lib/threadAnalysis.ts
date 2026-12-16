/**
 * threadAnalysis.ts — Conversation threading, response latency and open-loop detection.
 *
 * Splits a flat message stream into coherent discussion threads using reply
 * references, channels and inactivity gaps. For every thread it computes
 * participants, keywords, unanswered questions and response-time statistics.
 */

import { isQuestionText, type ParsedMessage } from './conversationParser';
import { tokenize } from './heuristicTriage';

export interface ThreadSummary {
  id: string;
  rootMessageId: string;
  messageIds: string[];
  messages: ParsedMessage[];
  participants: string[];
  startTimestamp: number | null;
  endTimestamp: number | null;
  durationMinutes: number | null;
  messageCount: number;
  replyCount: number;
  keywords: string[];
  unansweredQuestions: OpenQuestion[];
  responseLatenciesMinutes: number[];
  averageResponseMinutes: number | null;
  maxGapMinutes: number | null;
  isUnresolved: boolean;
  /** Simple 0–100 activity heat used to order threads in a sidebar. */
  activityScore: number;
}

export interface OpenQuestion {
  messageId: string;
  author: string;
  text: string;
  askedAt: number | null;
  minutesWaiting: number | null;
}

export interface ResponseStats {
  medianMinutes: number | null;
  p90Minutes: number | null;
  averageMinutes: number | null;
  sampleSize: number;
}

export interface ThreadAnalysisOptions {
  /** Inactivity gap (minutes) that starts a new thread in the same channel. */
  gapMinutes?: number;
  /** Reference time used to compute how long questions have been waiting. */
  now?: number;
  /** Only look for @mentions of this handle when checking direct questions. */
  targetHandle?: string;
  /** Maximum number of threads to return, ordered by activity. */
  maxThreads?: number;
}

export interface ThreadAnalysisResult {
  threads: ThreadSummary[];
  openQuestions: OpenQuestion[];
  responseStats: ResponseStats;
  totalThreads: number;
  unresolvedThreadCount: number;
}

const DEFAULT_GAP_MINUTES = 30;
const MINUTE = 60_000;

function round(value: number, decimals = 1): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Returns the p-th percentile (0–100) of a numeric array using linear
 * interpolation. Returns null for empty input.
 */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const clamped = Math.max(0, Math.min(100, p));
  if (sorted.length === 1) return round(sorted[0]!, 2);
  const rank = (clamped / 100) * (sorted.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  const weight = rank - lower;
  const lowerValue = sorted[lower] ?? sorted[0]!;
  const upperValue = sorted[upper] ?? sorted[sorted.length - 1]!;
  return round(lowerValue + (upperValue - lowerValue) * weight, 2);
}

/**
 * Computes median / p90 / average response latency from a sample.
 */
export function computeResponseStats(latenciesMinutes: number[]): ResponseStats {
  const valid = latenciesMinutes.filter((value) => Number.isFinite(value) && value >= 0);
  if (valid.length === 0) return { medianMinutes: null, p90Minutes: null, averageMinutes: null, sampleSize: 0 };
  const sum = valid.reduce((total, value) => total + value, 0);
  return {
    medianMinutes: percentile(valid, 50),
    p90Minutes: percentile(valid, 90),
    averageMinutes: round(sum / valid.length, 2),
    sampleSize: valid.length,
  };
}

/**
 * Measures the gap in minutes between consecutive messages when the author
 * changes. Empty/unknown timestamps are skipped to avoid skewing latency.
 */
export function extractResponseLatencies(messages: ParsedMessage[]): number[] {
  const latencies: number[] = [];
  for (let i = 1; i < messages.length; i += 1) {
    const previous = messages[i - 1];
    const current = messages[i];
    if (!previous || !current) continue;
    if (previous.author === current.author) continue;
    if (previous.isSystem || current.isSystem) continue;
    if (previous.timestamp === null || current.timestamp === null) continue;
    const delta = (current.timestamp - previous.timestamp) / MINUTE;
    if (delta >= 0) latencies.push(round(delta, 2));
  }
  return latencies;
}

/**
 * Extracts the most salient keywords from a thread using frequency with a
 * small bonus for longer (more specific) tokens.
 */
export function extractThreadKeywords(messages: ParsedMessage[], limit = 5): string[] {
  const counts = new Map<string, number>();
  for (const message of messages) {
    if (message.isSystem) continue;
    for (const token of tokenize(message.text)) {
      if (token.length < 3) continue;
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([token]) => token);
}

/**
 * Finds questions that never received a reply from a different author.
 */
export function findOpenQuestions(
  messages: ParsedMessage[],
  now: number = Date.now(),
  targetHandle: string = 'you'
): OpenQuestion[] {
  const open: OpenQuestion[] = [];
  const handle = targetHandle.replace(/^@/, '').toLowerCase();

  messages.forEach((message, index) => {
    if (message.isSystem || message.isBot) return;
    const text = message.text.trim();
    const isQuestion = isQuestionText(text);
    const isDirectTag = message.mentions.includes(handle) || message.mentions.includes('you');
    if (!isQuestion && !isDirectTag) return;
    if (!isQuestion && !/\?\s*$/.test(text) && !/\b(please|can you|could you|any update|thoughts)\b/i.test(text)) return;

    const questionTokens = tokenize(text).filter((token) => token.length > 3);
    let answered = false;
    for (let lookahead = index + 1; lookahead < messages.length; lookahead += 1) {
      const candidate = messages[lookahead];
      if (!candidate || candidate.isSystem) continue;
      if (candidate.author === message.author) continue;

      const tokens = new Set(tokenize(candidate.text));
      const overlap = questionTokens.filter((token) => tokens.has(token)).length;
      const directReply = candidate.mentions.includes(message.author.toLowerCase().replace(/[^a-z0-9._-]/g, ''));
      if (overlap >= 1 || directReply || /\b(yes|no|done|fixed|resolved|answered|sure|will do|on it)\b/i.test(candidate.text)) {
        answered = true;
        break;
      }
    }

    if (!answered) {
      const waiting =
        message.timestamp !== null ? Math.max(0, round((now - message.timestamp) / MINUTE, 1)) : null;
      open.push({
        messageId: message.id,
        author: message.author,
        text: text.length > 180 ? `${text.slice(0, 177)}…` : text,
        askedAt: message.timestamp,
        minutesWaiting: waiting,
      });
    }
  });

  // Longest waiting questions first; unknown timestamps last.
  return open.sort((a, b) => (b.minutesWaiting ?? -1) - (a.minutesWaiting ?? -1));
}

/**
 * Groups flat messages into threads. Rules, in priority order:
 *  1. A message with a `replyTo` hint joins the most recent thread from that author.
 *  2. Messages in the same channel within `gapMinutes` of the previous message join its thread.
 *  3. Everything else starts a new thread.
 */
export function groupMessagesIntoThreads(
  messages: ParsedMessage[],
  gapMinutes: number = DEFAULT_GAP_MINUTES
): ParsedMessage[][] {
  const gapMs = Math.max(1, gapMinutes) * MINUTE;
  const groups: ParsedMessage[][] = [];
  const lastThreadByAuthor = new Map<string, ParsedMessage[]>();

  for (const message of messages) {
    const previousGroup = groups[groups.length - 1];
    const previousMessage = previousGroup?.[previousGroup.length - 1];

    const canContinue =
      previousGroup !== undefined &&
      previousMessage !== undefined &&
      (previousMessage.channel ?? '') === (message.channel ?? '') &&
      (message.timestamp === null ||
        previousMessage.timestamp === null ||
        message.timestamp - previousMessage.timestamp <= gapMs);

    if (canContinue) {
      previousGroup.push(message);
      lastThreadByAuthor.set(message.author, previousGroup);
      continue;
    }

    // Explicit reply hint (stored as an author handle by the parser).
    if (message.replyTo) {
      const target = lastThreadByAuthor.get(message.replyTo) ??
        groups.find((group) => group.some((entry) => entry.author.toLowerCase() === message.replyTo?.toLowerCase()));
      if (target) {
        target.push(message);
        lastThreadByAuthor.set(message.author, target);
        continue;
      }
    }

    const group = [message];
    groups.push(group);
    lastThreadByAuthor.set(message.author, group);
  }

  return groups;
}

function summarizeThread(messages: ParsedMessage[], index: number, now: number, targetHandle: string): ThreadSummary {
  const participants = [...new Set(messages.filter((message) => !message.isSystem).map((message) => message.author))];
  const timestamps = messages
    .map((message) => message.timestamp)
    .filter((value): value is number => value !== null);
  const startTimestamp = timestamps.length > 0 ? Math.min(...timestamps) : null;
  const endTimestamp = timestamps.length > 0 ? Math.max(...timestamps) : null;
  const durationMinutes =
    startTimestamp !== null && endTimestamp !== null ? round((endTimestamp - startTimestamp) / MINUTE, 1) : null;

  const latencies = extractResponseLatencies(messages);
  const stats = computeResponseStats(latencies);
  const openQuestions = findOpenQuestions(messages, now, targetHandle);
  const gaps = latencies.length > 0 ? latencies : [];
  const maxGapMinutes = gaps.length > 0 ? Math.max(...gaps) : null;
  const rootMessage = messages[0];

  const activityScore = Math.min(
    100,
    Math.round(messages.length * 6 + participants.length * 8 + openQuestions.length * 10 + Math.min(latencies.length, 5) * 2)
  );

  return {
    id: `thread-${index}-${rootMessage?.id ?? 'root'}`,
    rootMessageId: rootMessage?.id ?? `root-${index}`,
    messageIds: messages.map((message) => message.id),
    messages,
    participants,
    startTimestamp,
    endTimestamp,
    durationMinutes,
    messageCount: messages.length,
    replyCount: Math.max(0, messages.length - 1),
    keywords: extractThreadKeywords(messages, 5),
    unansweredQuestions: openQuestions,
    responseLatenciesMinutes: latencies,
    averageResponseMinutes: stats.averageMinutes,
    maxGapMinutes,
    isUnresolved: openQuestions.length > 0,
    activityScore,
  };
}

/**
 * Full thread analysis pipeline. Threads are ordered by activity score so the
 * most heated or unresolved conversations surface first.
 */
export function analyzeThreads(
  messages: ParsedMessage[],
  options: ThreadAnalysisOptions = {}
): ThreadAnalysisResult {
  const gapMinutes = options.gapMinutes ?? DEFAULT_GAP_MINUTES;
  const now = options.now ?? Date.now();
  const targetHandle = options.targetHandle ?? 'you';
  const groups = groupMessagesIntoThreads(messages, gapMinutes);
  const threads = groups.map((group, index) => summarizeThread(group, index, now, targetHandle));

  const ordered = [...threads].sort(
    (a, b) => b.activityScore - a.activityScore || (a.startTimestamp ?? 0) - (b.startTimestamp ?? 0)
  );
  const limited = options.maxThreads ? ordered.slice(0, Math.max(0, options.maxThreads)) : ordered;

  const allLatencies = threads.flatMap((thread) => thread.responseLatenciesMinutes);
  const openQuestions = threads
    .flatMap((thread) => thread.unansweredQuestions)
    .sort((a, b) => (b.minutesWaiting ?? -1) - (a.minutesWaiting ?? -1));

  return {
    threads: limited,
    openQuestions,
    responseStats: computeResponseStats(allLatencies),
    totalThreads: threads.length,
    unresolvedThreadCount: threads.filter((thread) => thread.isUnresolved).length,
  };
}

/**
 * Formats a latency value as a compact human label ("4m", "1h 12m", "2d").
 */
export function formatDurationMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—';
  if (minutes < 1) return '<1m';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  if (hours < 24) return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  return remainingHours === 0 ? `${days}d` : `${days}d ${remainingHours}h`;
}

/**
 * Lightweight ASCII bar sparkline for response-time distributions in terminals.
 */
export function latencySparkline(latencies: number[]): string {
  if (latencies.length === 0) return '';
  const bars = '▁▂▃▄▅▆▇█';
  const max = Math.max(...latencies, 1);
  return latencies
    .map((value) => {
      const index = Math.min(bars.length - 1, Math.floor((value / max) * (bars.length - 1)));
      return bars[index] ?? '▁';
    })
    .join('');
}
