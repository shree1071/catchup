/**
 * conversationParser.ts — Multi-platform transcript ingestion for CatchUp.
 *
 * Normalizes raw chat exports from Microsoft Teams, Slack, Discord and plain
 * copy-pasted text into a single `ParsedMessage[]` shape that every downstream
 * triage engine in `src/lib/` can consume.
 *
 * Design goals:
 *  - Zero dependencies and completely deterministic (safe for unit tests).
 *  - Tolerates messy real-world transcripts (continuation lines, system events,
 *    bots, markdown links, code fences, emoji reactions).
 *  - Never throws on malformed input: unknown lines are folded into the previous
 *    message as continuation text.
 */

export type SourcePlatform = 'teams' | 'slack' | 'discord' | 'plain';

export interface MessageReaction {
  emoji: string;
  count: number;
  reactors: string[];
}

export interface ParsedMessage {
  id: string;
  index: number;
  author: string;
  authorHandle: string | null;
  timestamp: number | null;
  timeLabel: string | null;
  channel: string | null;
  text: string;
  mentions: string[];
  links: string[];
  codeBlocks: string[];
  tags: string[];
  reactions: MessageReaction[];
  isSystem: boolean;
  isBot: boolean;
  replyTo: string | null;
  wordCount: number;
}

export interface ParseOptions {
  platform?: SourcePlatform | 'auto';
  channel?: string | null;
  referenceDate?: Date;
  defaultAuthor?: string;
}

export interface ConversationStats {
  totalMessages: number;
  humanMessages: number;
  systemMessages: number;
  participantCount: number;
  participants: string[];
  firstTimestamp: number | null;
  lastTimestamp: number | null;
  timeSpanMinutes: number | null;
  totalWords: number;
  mentionCount: number;
  linkCount: number;
  codeBlockCount: number;
  questionCount: number;
  averageWordsPerMessage: number;
  busiestAuthor: { author: string; messages: number } | null;
}

export interface SlackExportMessage {
  type?: string;
  subtype?: string;
  user?: string;
  username?: string;
  text?: string;
  ts?: string;
  thread_ts?: string;
  bot_id?: string;
  reactions?: Array<{ name?: string; count?: number; users?: string[] }>;
}

const MONTH_INDEX: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

const SYSTEM_PATTERNS: RegExp[] = [
  /^.{0,60}\b(joined|left|added|removed|pinned|unpinned|renamed|started|ended|created|archived)\b.{0,80}$/i,
  /^.{0,60}\b(changed the (topic|channel name|group name)|set the topic)\b/i,
  /^.{0,60}\b(missed a call|started a meeting|recording (started|stopped))\b/i,
];

const BOT_NAME_PATTERN = /(?:^|[\s._-])(bot|devops-bot|github|jira|ci|pagerduty|alertmanager|jenkins|webhook)(?:$|[\s._-])/i;

const URL_PATTERN = /\bhttps?:\/\/[^\s<>"')]+/gi;
const MENTION_PATTERN = /(?:^|[\s(])@([a-zA-Z0-9._-]{2,40})/g;
const TAG_PATTERN = /(?:^|[\s(])(#[a-zA-Z0-9][a-zA-Z0-9_-]{1,40})/g;
const CODE_FENCE_PATTERN = /```([\s\S]*?)```/g;
const INLINE_CODE_PATTERN = /`([^`\n]+)`/g;

/**
 * Parses an informal clock label such as "10:14 AM", "4:30pm", "16:05" or "9 PM".
 * Returns null when the label cannot be interpreted safely.
 */
export function parseClockTime(raw: string): { hours: number; minutes: number } | null {
  const cleaned = raw.trim().replace(/^\[/, '').replace(/\]$/, '');
  const match = cleaned.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\.?$/i);
  if (!match) return null;

  let hours = Number(match[1]);
  const minutes = Number(match[2] ?? '0');
  const meridiem = match[3]?.toLowerCase();

  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  if (minutes < 0 || minutes > 59) return null;

  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === 'pm' && hours !== 12) hours += 12;
    if (meridiem === 'am' && hours === 12) hours = 0;
  } else if (hours < 0 || hours > 23) {
    return null;
  }

  return { hours, minutes };
}

/**
 * Resolves a human-readable timestamp label against a reference date.
 * Supports ISO-8601, "Today 10:14", "Yesterday 9:05 PM", "Dec 15, 10:14 AM"
 * and bare clock times (assumed to be on the reference date).
 */
export function resolveTimestamp(label: string | null | undefined, referenceDate: Date = new Date()): number | null {
  if (!label) return null;
  const text = label.trim();
  if (!text) return null;

  // Full ISO timestamp (with or without Z / offset)
  if (/^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(text)) {
    const normalized = text.includes('T') ? text : text.replace(' ', 'T');
    const parsed = Date.parse(normalized);
    if (!Number.isNaN(parsed)) return parsed;
  }

  // Epoch seconds / milliseconds
  if (/^\d{10}$/.test(text)) return Number(text) * 1000;
  if (/^\d{13}$/.test(text)) return Number(text);

  const base = new Date(referenceDate.getTime());
  const dayOnly = (() => {
    const d = new Date(base.getTime());
    d.setHours(0, 0, 0, 0);
    return d;
  })();

  const relativeDay = (() => {
    if (/^yesterday\b/i.test(text)) {
      const d = new Date(dayOnly.getTime() - 86_400_000);
      return d;
    }
    if (/^tomorrow\b/i.test(text)) {
      const d = new Date(dayOnly.getTime() + 86_400_000);
      return d;
    }
    return dayOnly;
  })();

  const withoutPrefix = text
    .replace(/^(today|yesterday|tomorrow)\s*,?\s*/i, '')
    .replace(/^on\s+/i, '')
    .trim();

  // Month-day forms: "Dec 15, 10:14 AM", "15 Dec 10:14", "12/15 10:14"
  const monthNameMatch = withoutPrefix.match(
    /^([a-zA-Z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?(?:,?\s+(.+))?$/
  );
  if (monthNameMatch) {
    const monthKey = monthNameMatch[1]!.slice(0, 3).toLowerCase();
    const month = MONTH_INDEX[monthKey];
    if (month !== undefined) {
      const day = Number(monthNameMatch[2]);
      const year = monthNameMatch[3] ? Number(monthNameMatch[3]) : base.getFullYear();
      const timePart = monthNameMatch[4] ? parseClockTime(monthNameMatch[4]) : null;
      if (day >= 1 && day <= 31) {
        const result = new Date(year, month, day, timePart?.hours ?? 0, timePart?.minutes ?? 0, 0, 0);
        return result.getTime();
      }
    }
  }

  const dayFirstMatch = withoutPrefix.match(/^(\d{1,2})\s+([a-zA-Z]{3,9})(?:,?\s+(\d{4}))?(?:,?\s+(.+))?$/);
  if (dayFirstMatch) {
    const month = MONTH_INDEX[dayFirstMatch[2]!.slice(0, 3).toLowerCase()];
    if (month !== undefined) {
      const day = Number(dayFirstMatch[1]);
      const year = dayFirstMatch[3] ? Number(dayFirstMatch[3]) : base.getFullYear();
      const timePart = dayFirstMatch[4] ? parseClockTime(dayFirstMatch[4]) : null;
      if (day >= 1 && day <= 31) {
        return new Date(year, month, day, timePart?.hours ?? 0, timePart?.minutes ?? 0, 0, 0).getTime();
      }
    }
  }

  const slashDateMatch = withoutPrefix.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?:,?\s+(.+))?$/);
  if (slashDateMatch) {
    const month = Number(slashDateMatch[1]) - 1;
    const day = Number(slashDateMatch[2]);
    let year = slashDateMatch[3] ? Number(slashDateMatch[3]) : base.getFullYear();
    if (year < 100) year += 2000;
    const timePart = slashDateMatch[4] ? parseClockTime(slashDateMatch[4]) : null;
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return new Date(year, month, day, timePart?.hours ?? 0, timePart?.minutes ?? 0, 0, 0).getTime();
    }
  }

  // Clock only: "10:14 AM"
  const clock = parseClockTime(withoutPrefix);
  if (clock) {
    const d = new Date(relativeDay.getTime());
    d.setHours(clock.hours, clock.minutes, 0, 0);
    return d.getTime();
  }

  return null;
}

function fnv1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Splits an author token like "Alex (SRE)", "@sarah_dev" or
 * "Sarah Connor <sarah@acme.io>" into a display name and an optional handle.
 */
export function normalizeAuthor(raw: string): { name: string; handle: string | null; role: string | null } {
  let text = raw.trim().replace(/^@/, '');

  // "Name <email>" form
  const emailMatch = text.match(/^(.+?)\s*<([^>]+)>$/);
  if (emailMatch) {
    text = emailMatch[1]!.trim();
  }

  // "Name (Role)" form
  let role: string | null = null;
  const roleMatch = text.match(/^(.+?)\s*\(([^)]+)\)$/);
  if (roleMatch) {
    text = roleMatch[1]!.trim();
    role = roleMatch[2]!.trim();
  }

  const handleMatch = text.match(/^@?([a-zA-Z0-9._-]+)$/);
  const handle = handleMatch && /[_.\d-]/.test(handleMatch[1]!) ? handleMatch[1]!.replace(/^@/, '') : role ? text.toLowerCase().replace(/\s+/g, '') : null;

  return { name: text, handle, role };
}

export function extractMentions(text: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const match of text.matchAll(MENTION_PATTERN)) {
    const handle = (match[1] ?? '').toLowerCase();
    if (!handle || seen.has(handle)) continue;
    // Ignore email-like fragments and common false positives
    if (handle.endsWith('.com') || handle.endsWith('.org')) continue;
    seen.add(handle);
    result.push(handle);
  }
  return result;
}

export function extractLinks(text: string): string[] {
  const links: string[] = [];
  for (const match of text.matchAll(URL_PATTERN)) {
    const raw = match[0];
    if (!raw) continue;
    const trimmed = raw.replace(/[.,;:!?]+$/, '');
    if (!links.includes(trimmed)) links.push(trimmed);
  }
  return links;
}

export function extractTags(text: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const match of text.matchAll(TAG_PATTERN)) {
    const tag = (match[1] ?? '').toLowerCase();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
  }
  return tags;
}

export function extractCodeBlocks(text: string): string[] {
  const blocks: string[] = [];
  for (const match of text.matchAll(CODE_FENCE_PATTERN)) {
    const body = (match[1] ?? '').trim();
    if (body) blocks.push(body);
  }
  for (const match of text.matchAll(INLINE_CODE_PATTERN)) {
    const body = (match[1] ?? '').trim();
    if (body && !blocks.includes(body)) blocks.push(body);
  }
  return blocks;
}

export function isSystemMessage(author: string, text: string): boolean {
  if (/^(system|microsoft teams|slackbot|discord)$/i.test(author.trim())) return true;
  return SYSTEM_PATTERNS.some((pattern) => pattern.test(text.trim()));
}

export function isBotAuthor(author: string, handle?: string | null): boolean {
  return BOT_NAME_PATTERN.test(author) || (handle ? BOT_NAME_PATTERN.test(handle) : false);
}

export function countWords(text: string): number {
  const matches = text.trim().match(/[A-Za-z0-9'’_-]+/g);
  return matches ? matches.length : 0;
}

interface HeaderMatch {
  timeLabel: string;
  authorToken: string;
  body: string;
}

const HEADER_PATTERNS: RegExp[] = [
  // [10:14 AM] Alex (SRE): message
  /^\[([^\]]{1,40})\]\s+([^:\n]{1,80}?):\s*(.*)$/,
  // 10:14 AM - Alex: message  |  10:14 AM  Alex: message
  /^(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*(?:-|–|—)?\s+([^:\n]{1,80}?):\s*(.*)$/i,
  // **Alex** [10:14 AM]: message
  /^\*\*([^*]{1,60})\*\*\s*\[([^\]]{1,40})\]:\s*(.*)$/,
  // [2026-12-15T10:14:00Z] Alex: message
  /^\[(\d{4}-\d{2}-\d{2}[T\s][^\]]{1,25})\]\s+([^:\n]{1,80}?):\s*(.*)$/,
];

function matchHeader(line: string): HeaderMatch | null {
  // Pattern 3 (**Name** [time]: text) needs swapped capture groups
  const bold = line.match(HEADER_PATTERNS[2]!);
  if (bold) {
    return { timeLabel: bold[2] ?? '', authorToken: bold[1] ?? '', body: bold[3] ?? '' };
  }
  for (const pattern of [HEADER_PATTERNS[0]!, HEADER_PATTERNS[3]!, HEADER_PATTERNS[1]!]) {
    const match = line.match(pattern);
    if (match) {
      return { timeLabel: match[1] ?? '', authorToken: match[2] ?? '', body: match[3] ?? '' };
    }
  }
  return null;
}

/**
 * Heuristically detects which platform produced a raw transcript.
 */
export function detectPlatform(raw: string): SourcePlatform {
  if (/^\s*\[\d{4}-\d{2}-\d{2}T/m.test(raw)) return 'teams';
  if (/^\s*\*\*[^*]+\*\*\s*\[/m.test(raw)) return 'discord';
  if (/^\s*\[[^\]]+\]\s+[^:\n]+:\s/m.test(raw)) return 'slack';
  if (/^\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)\s+-\s+/im.test(raw)) return 'teams';
  if (/^\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s+[^\s:][^:\n]*:\s/im.test(raw)) return 'slack';
  return 'plain';
}

function emptyMessage(index: number, author: string, channel: string | null): ParsedMessage {
  return {
    id: `msg-${index}-${fnv1a(`${author}:${index}`)}`,
    index,
    author,
    authorHandle: null,
    timestamp: null,
    timeLabel: null,
    channel,
    text: '',
    mentions: [],
    links: [],
    codeBlocks: [],
    tags: [],
    reactions: [],
    isSystem: false,
    isBot: false,
    replyTo: null,
    wordCount: 0,
  };
}

function finalizeMessage(message: ParsedMessage, referenceDate: Date): ParsedMessage {
  const normalized = normalizeAuthor(message.author);
  const text = message.text.trim();
  return {
    ...message,
    author: normalized.name || message.author,
    authorHandle: normalized.handle,
    text,
    mentions: extractMentions(text),
    links: extractLinks(text),
    codeBlocks: extractCodeBlocks(text),
    tags: extractTags(text),
    isSystem: message.isSystem || isSystemMessage(message.author, text),
    isBot: message.isBot || isBotAuthor(message.author, normalized.handle),
    timestamp: message.timestamp ?? resolveTimestamp(message.timeLabel, referenceDate),
    wordCount: countWords(text),
  };
}

/**
 * Parses a line-oriented chat transcript into normalized messages.
 * Works for Teams, Slack and Discord style exports as well as free-form text
 * where each significant line becomes a message from `defaultAuthor`.
 */
export function parseConversation(raw: string, options: ParseOptions = {}): ParsedMessage[] {
  const platform = options.platform && options.platform !== 'auto' ? options.platform : detectPlatform(raw);
  const referenceDate = options.referenceDate ?? new Date();
  const channel = options.channel ?? null;
  const defaultAuthor = options.defaultAuthor ?? 'Unknown';
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');

  const messages: ParsedMessage[] = [];
  let current: ParsedMessage | null = null;
  let inCodeFence = false;

  const pushCurrent = () => {
    if (!current) return;
    const finalized = finalizeMessage(current, referenceDate);
    if (finalized.text.length > 0 || finalized.isSystem) {
      messages.push(finalized);
    }
    current = null;
  };

  if (platform === 'plain') {
    let index = 0;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line.startsWith('```')) {
        inCodeFence = !inCodeFence;
      }
      const message = emptyMessage(index, defaultAuthor, channel);
      message.text = line;
      index += 1;
      messages.push(finalizeMessage(message, referenceDate));
    }
    // Re-join consecutive lines of the same author? Plain mode treats each line
    // as its own message, which is what operators expect from pasted logs.
    return messages;
  }

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) continue;

    if (line.trim().startsWith('```')) {
      inCodeFence = !inCodeFence;
      if (current) current.text += `\n${line}`;
      continue;
    }

    if (inCodeFence) {
      if (current) current.text += `\n${line}`;
      continue;
    }

    // Discord/Teams style reply reference: "> replying to @alex: ..."
    const replyMatch = line.match(/^\s*>\s*replying to\s+@?([a-zA-Z0-9._-]+)/i);
    if (replyMatch && current) {
      current.replyTo = replyMatch[1] ?? null;
      continue;
    }

    const header = matchHeader(line.trim());
    if (header) {
      pushCurrent();
      const message = emptyMessage(messages.length, header.authorToken.trim(), channel);
      message.timeLabel = header.timeLabel.trim();
      message.text = header.body;
      current = message;
      continue;
    }

    // Reaction summary lines: "  👍 3  🎉 1"
    const reactionMatch = line.match(/^\s+(.+)$/);
    if (reactionMatch && current && /(?:[\u{1F300}-\u{1FAFF}]|\+1|:[a-z0-9_+-]+:)/u.test(reactionMatch[1] ?? '')) {
      const parts = (reactionMatch[1] ?? '').trim().split(/\s{2,}/);
      let parsedAny = false;
      for (const part of parts) {
        const m = part.match(/^(.+?)\s+(\d+)$/u);
        if (m) {
          current.reactions.push({ emoji: m[1] ?? '', count: Number(m[2]), reactors: [] });
          parsedAny = true;
        }
      }
      if (parsedAny) continue;
    }

    if (current) {
      current.text += `\n${line}`;
    } else {
      // Leading content before the first header becomes a message from the default author.
      const message = emptyMessage(0, defaultAuthor, channel);
      message.text = line;
      current = message;
    }
  }
  pushCurrent();

  // Re-index to guarantee sequential indices after filtering empty messages.
  return messages.map((message, idx) => ({ ...message, index: idx }));
}

/**
 * Converts a Slack API / export message array into ParsedMessage[].
 * `userLookup` maps Slack user IDs to display names when available.
 */
export function parseSlackExport(
  messages: SlackExportMessage[],
  options: ParseOptions & { channel?: string | null; userLookup?: Record<string, string> } = {}
): ParsedMessage[] {
  const referenceDate = options.referenceDate ?? new Date();
  const channel = options.channel ?? null;
  const lookup = options.userLookup ?? {};
  const parsed: ParsedMessage[] = [];

  messages.forEach((entry, idx) => {
    const text = (entry.text ?? '').trim();
    if (!text) return;
    if (entry.type && entry.type !== 'message') return;
    if (entry.subtype && /channel_(join|leave)|bot_(add|remove)/.test(entry.subtype)) {
      // Keep join/leave events as system messages so timeline math stays accurate.
    }

    const userId = entry.user ?? entry.username ?? 'unknown';
    const author = lookup[userId] ?? entry.username ?? userId;
    const ts = entry.ts && /^\d+(?:\.\d+)?$/.test(entry.ts) ? Math.round(Number(entry.ts) * 1000) : null;
    const message = emptyMessage(parsed.length, author, channel);
    message.text = text;
    message.timestamp = ts;
    message.timeLabel = ts ? new Date(ts).toISOString() : null;
    message.replyTo = entry.thread_ts && entry.thread_ts !== entry.ts ? entry.thread_ts : null;
    message.isBot = Boolean(entry.bot_id);
    message.isSystem = Boolean(entry.subtype && /channel_(join|leave)/.test(entry.subtype));
    message.reactions = (entry.reactions ?? []).map((reaction) => ({
      emoji: reaction.name ?? 'unknown',
      count: reaction.count ?? 0,
      reactors: reaction.users ?? [],
    }));
    message.id = `slack-${entry.ts ?? idx}-${idx}`;
    parsed.push(finalizeMessage(message, referenceDate));
  });

  return parsed.map((message, idx) => ({ ...message, index: idx }));
}

const QUESTION_START = /^(?:why|how|what|when|where|who|which|can|could|should|would|is|are|do|does|did|anyone|any)\b/i;

export function isQuestionText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (trimmed.includes('?')) return true;
  return QUESTION_START.test(trimmed) && trimmed.split(/\s+/).length <= 18;
}

/**
 * Aggregate statistics used by analytics, digests and the UI header.
 */
export function computeConversationStats(messages: ParsedMessage[]): ConversationStats {
  const participants = new Set<string>();
  const timestamps: number[] = [];
  const authorCounts = new Map<string, number>();
  let humanMessages = 0;
  let systemMessages = 0;
  let totalWords = 0;
  let mentionCount = 0;
  let linkCount = 0;
  let codeBlockCount = 0;
  let questionCount = 0;

  for (const message of messages) {
    totalWords += message.wordCount;
    mentionCount += message.mentions.length;
    linkCount += message.links.length;
    codeBlockCount += message.codeBlocks.length;
    if (isQuestionText(message.text)) questionCount += 1;

    if (message.isSystem) {
      systemMessages += 1;
    } else {
      humanMessages += 1;
      participants.add(message.author);
      authorCounts.set(message.author, (authorCounts.get(message.author) ?? 0) + 1);
    }
    if (message.timestamp !== null) timestamps.push(message.timestamp);
  }

  let busiestAuthor: { author: string; messages: number } | null = null;
  for (const [author, count] of authorCounts.entries()) {
    if (!busiestAuthor || count > busiestAuthor.messages) {
      busiestAuthor = { author, messages: count };
    }
  }

  const firstTimestamp = timestamps.length > 0 ? Math.min(...timestamps) : null;
  const lastTimestamp = timestamps.length > 0 ? Math.max(...timestamps) : null;
  const timeSpanMinutes =
    firstTimestamp !== null && lastTimestamp !== null ? Math.round((lastTimestamp - firstTimestamp) / 60000) : null;

  return {
    totalMessages: messages.length,
    humanMessages,
    systemMessages,
    participantCount: participants.size,
    participants: [...participants].sort(),
    firstTimestamp,
    lastTimestamp,
    timeSpanMinutes,
    totalWords,
    mentionCount,
    linkCount,
    codeBlockCount,
    questionCount,
    averageWordsPerMessage: humanMessages > 0 ? Math.round((totalWords / humanMessages) * 10) / 10 : 0,
    busiestAuthor,
  };
}

/**
 * Strips URL tracking parameters and normalizes a link for deduplication.
 */
export function canonicalizeLink(url: string): string {
  try {
    const parsed = new URL(url);
    const dropParams = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'ref', 'fbclid', 'gclid'];
    for (const key of dropParams) parsed.searchParams.delete(key);
    parsed.hash = '';
    const normalized = `${parsed.protocol}//${parsed.host.toLowerCase()}${parsed.pathname.replace(/\/$/, '')}`;
    const query = parsed.searchParams.toString();
    return query ? `${normalized}?${query}` : normalized;
  } catch {
    return url.trim();
  }
}
