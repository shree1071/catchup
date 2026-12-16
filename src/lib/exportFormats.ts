/**
 * exportFormats.ts — Shareable exports for CatchUp triage output.
 *
 * Converts triage reports and action boards into interoperable formats:
 *  - RFC 4180 CSV for spreadsheets
 *  - RFC 5545 iCalendar (.ics) for Google/Outlook/Apple calendars
 *  - Slack Block Kit JSON for channel broadcasts
 *  - Markdown checklists and pretty JSON bundles
 */

import type { ActionRecord } from './actionItemStore';
import type { TriageReport, UrgencyTier } from './heuristicTriage';

export interface CsvOptions {
  columns?: string[];
  /** Prepend a UTF-8 BOM so Excel opens the file with correct encoding. */
  bom?: boolean;
}

export interface CalendarEvent {
  uid?: string;
  title: string;
  start: number | Date;
  end?: number | Date;
  allDay?: boolean;
  description?: string;
  location?: string;
  url?: string;
  status?: 'CONFIRMED' | 'TENTATIVE' | 'CANCELLED';
}

export interface IcsOptions {
  calendarName?: string;
  prodId?: string;
  /** DTSTAMP value in epoch milliseconds. Defaults to 0 for deterministic output. */
  now?: number;
}

export interface SlackMessagePayload {
  text: string;
  blocks: Array<Record<string, unknown>>;
  mrkdwn: boolean;
}

const URGENCY_COLOR: Record<UrgencyTier, string> = {
  P0: '🔴',
  P1: '🟠',
  P2: '🟡',
  P3: '🟢',
};

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Escapes a single CSV field according to RFC 4180. Numbers and booleans are
 * stringified; null/undefined become empty; objects become compact JSON.
 */
export function escapeCsvField(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text: string;
  if (typeof value === 'string') text = value;
  else if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') text = String(value);
  else if (value instanceof Date) text = value.toISOString();
  else {
    try {
      text = JSON.stringify(value);
    } catch {
      text = String(value);
    }
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Serialises an array of flat records to CSV with a header row.
 */
export function toCsv(rows: Array<Record<string, unknown>>, options: CsvOptions = {}): string {
  const columns: string[] = options.columns
    ? [...options.columns]
    : [...new Set(rows.flatMap((row) => Object.keys(row)))];

  if (columns.length === 0) return '';
  const lines: string[] = [columns.map(escapeCsvField).join(',')];
  for (const row of rows) {
    lines.push(columns.map((column) => escapeCsvField(row[column])).join(','));
  }
  const body = lines.join('\r\n');
  return options.bom ? `\uFEFF${body}` : body;
}

/**
 * Exports the action board to CSV for spreadsheet tracking.
 */
export function actionsToCsv(records: ActionRecord[]): string {
  const rows = records.map((record) => ({
    id: record.id,
    task: record.task,
    assignee: record.assignee,
    priority: record.priority,
    status: record.status,
    completed: record.completed,
    due: record.dueAt !== null ? new Date(record.dueAt).toISOString() : '',
    deadlineText: record.deadlineText ?? '',
    sourceMessageId: record.sourceMessageId ?? '',
    tags: record.tags.join('; '),
    notes: record.notes,
    createdAt: new Date(record.createdAt).toISOString(),
    updatedAt: new Date(record.updatedAt).toISOString(),
  }));
  return toCsv(rows, {
    columns: [
      'id',
      'task',
      'assignee',
      'priority',
      'status',
      'completed',
      'due',
      'deadlineText',
      'sourceMessageId',
      'tags',
      'notes',
      'createdAt',
      'updatedAt',
    ],
  });
}

/**
 * Escapes text for iCalendar properties (RFC 5545 §3.3.11).
 */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Folds a content line at 75 octets (approximated by characters) using CRLF +
 * single space, as required by RFC 5545 §3.1.
 */
export function foldIcsLine(line: string, maxLength = 75): string {
  if (line.length <= maxLength) return line;
  const chunks: string[] = [];
  let index = 0;
  // First line can hold `maxLength`; continuation lines start with a space so
  // they can hold `maxLength - 1` content characters.
  chunks.push(line.slice(0, maxLength));
  index = maxLength;
  while (index < line.length) {
    chunks.push(` ${line.slice(index, index + maxLength - 1)}`);
    index += maxLength - 1;
  }
  return chunks.join('\r\n');
}

/**
 * Formats an epoch millisecond timestamp as an iCalendar UTC date-time.
 */
export function formatIcsDateTime(timestamp: number): string {
  const date = new Date(timestamp);
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/**
 * Formats a timestamp as an iCalendar DATE value (all-day events, UTC day).
 */
export function formatIcsDate(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
}

function toTimestamp(value: number | Date | undefined): number | null {
  if (value === undefined) return null;
  const timestamp = value instanceof Date ? value.getTime() : value;
  return Number.isFinite(timestamp) ? timestamp : null;
}

/**
 * Generates a complete VCALENDAR document from events. All-day events use DATE
 * values; timed events are emitted in UTC.
 */
export function toIcsCalendar(events: CalendarEvent[], options: IcsOptions = {}): string {
  const prodId = options.prodId ?? '-//CatchUp Triage//CatchUp Exporter 1.0//EN';
  const calendarName = options.calendarName ?? 'CatchUp Deadlines';
  const dtstamp = formatIcsDateTime(options.now ?? 0);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${prodId}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  events.forEach((event, index) => {
    const start = toTimestamp(event.start);
    if (start === null) return;
    const end = toTimestamp(event.end) ?? (event.allDay ? start + 86_400_000 : start + 3_600_000);
    const uid = event.uid ?? `catchup-event-${index}-${start}@catchup.local`;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${escapeIcsText(uid)}`);
    lines.push(`DTSTAMP:${dtstamp}`);
    if (event.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${formatIcsDate(start)}`);
      lines.push(`DTEND;VALUE=DATE:${formatIcsDate(Math.max(end, start + 86_400_000))}`);
    } else {
      lines.push(`DTSTART:${formatIcsDateTime(start)}`);
      lines.push(`DTEND:${formatIcsDateTime(Math.max(end, start))}`);
    }
    lines.push(`SUMMARY:${escapeIcsText(event.title)}`);
    if (event.description) lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`);
    if (event.location) lines.push(`LOCATION:${escapeIcsText(event.location)}`);
    if (event.url) lines.push(`URL:${escapeIcsText(event.url)}`);
    lines.push(`STATUS:${event.status ?? 'CONFIRMED'}`);
    lines.push('END:VEVENT');
  });

  lines.push('END:VCALENDAR');
  return lines.map((line) => foldIcsLine(line)).join('\r\n');
}

/**
 * Converts action records with due dates into calendar events.
 */
export function actionRecordsToEvents(records: ActionRecord[]): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  for (const record of records) {
    if (record.dueAt === null) continue;
    if (record.status === 'done' || record.status === 'dropped') continue;
    const details: string[] = [
      `Owner: ${record.assignee}`,
      `Priority: ${record.priority}`,
      `Status: ${record.status}`,
    ];
    if (record.deadlineText) details.push(`Original deadline: ${record.deadlineText}`);
    if (record.notes) details.push(`Notes: ${record.notes}`);
    events.push({
      uid: `${record.id}@catchup.local`,
      title: `[${record.priority}] ${record.task}`,
      start: record.dueAt,
      end: record.dueAt + 30 * 60_000,
      description: details.join('\n'),
      status: 'CONFIRMED',
    });
  }
  return events.sort((a, b) => toTimestamp(a.start)! - toTimestamp(b.start)!);
}

/**
 * Builds an .ics calendar for action items. Returns an empty string when no
 * action has a concrete due date.
 */
export function actionsToIcs(records: ActionRecord[], options: IcsOptions = {}): string {
  const events = actionRecordsToEvents(records);
  if (events.length === 0) return '';
  return toIcsCalendar(events, { calendarName: 'CatchUp Action Items', ...options });
}

/**
 * Renders action records as a GitHub task-list Markdown checklist.
 */
export function actionsToMarkdownChecklist(records: ActionRecord[], includeMeta = true): string {
  if (records.length === 0) return '_No action items._';
  return records
    .map((record) => {
      const box = record.status === 'done' ? '[x]' : '[ ]';
      const meta = includeMeta
        ? ` — **${record.assignee}** · ${record.priority}${record.deadlineText ? ` · due: ${record.deadlineText}` : ''}`
        : '';
      return `- ${box} ${record.task}${meta}`;
    })
    .join('\n');
}

/**
 * Produces a Slack Block Kit message for a triage report.
 */
export function toSlackBlockKit(report: TriageReport, options: { channel?: string } = {}): SlackMessagePayload {
  const blocks: Array<Record<string, unknown>> = [];
  const headerText = `${URGENCY_COLOR[report.urgency]} CatchUp Triage — ${report.urgency}`.slice(0, 150);
  blocks.push({ type: 'header', text: { type: 'plain_text', text: headerText } });

  const contextParts = [
    `Score ${report.score}/100`,
    `${report.counts.messages} messages`,
    `${report.counts.actions} actions`,
    `${report.counts.decisions} decisions`,
    options.channel ? `Channel ${options.channel}` : null,
  ].filter((part): part is string => part !== null);
  blocks.push({ type: 'context', elements: [{ type: 'mrkdwn', text: contextParts.join(' · ') }] });

  blocks.push({ type: 'divider' });

  const summaryLines = report.summary.slice(0, 5).map((line) => `• ${line}`);
  blocks.push({
    type: 'section',
    text: { type: 'mrkdwn', text: `*Summary*\n${summaryLines.join('\n')}`.slice(0, 2900) },
  });

  if (report.actions.length > 0) {
    const actionLines = report.actions
      .slice(0, 6)
      .map((action) => `• ${URGENCY_COLOR[action.priority] ?? ''} *${action.priority}* ${action.task} — _${action.assignee}_${action.deadlineText ? ` (due ${action.deadlineText})` : ''}`);
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: `*Action Items*\n${actionLines.join('\n')}`.slice(0, 2900) },
    });
  }

  if (report.decisions.length > 0) {
    const decisionLines = report.decisions.slice(0, 4).map((decision) => `• ${decision.text}`);
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: `*Decisions*\n${decisionLines.join('\n')}`.slice(0, 2900) },
    });
  }

  if (report.mentions.length > 0) {
    const mentionLines = report.mentions.slice(0, 4).map((mention) => `• ${mention.author}: ${mention.message}`);
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: `*Mentions of You*\n${mentionLines.join('\n')}`.slice(0, 2900) },
    });
  }

  blocks.push({
    type: 'actions',
    elements: [
      {
        type: 'button',
        text: { type: 'plain_text', text: 'Open in CatchUp' },
        style: report.urgency === 'P0' ? 'danger' : 'primary',
        action_id: 'open_catchup',
        value: `triage:${report.urgency}`,
      },
      {
        type: 'button',
        text: { type: 'plain_text', text: 'Export checklist' },
        action_id: 'export_checklist',
        value: 'export:markdown',
      },
    ],
  });

  return {
    text: `CatchUp Triage ${report.urgency} — ${report.summary[0] ?? 'Digest ready'}`,
    blocks,
    mrkdwn: true,
  };
}

/**
 * Serialises any payload as pretty JSON with circular-reference protection.
 */
export function toJsonExport(payload: unknown, pretty = true): string {
  const seen = new WeakSet<object>();
  try {
    return JSON.stringify(
      payload,
      (_key, value: unknown) => {
        if (typeof value === 'object' && value !== null) {
          if (seen.has(value)) return '[Circular]';
          seen.add(value);
        }
        return value;
      },
      pretty ? 2 : 0
    );
  } catch {
    return JSON.stringify({ error: 'Serialization failed' });
  }
}

/**
 * Generates a filename-safe slug for a report export.
 */
export function exportFileName(prefix: string, extension: string, now: number = Date.now()): string {
  const date = new Date(now);
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  const safePrefix = prefix.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'catchup';
  const safeExtension = extension.replace(/^\./, '').replace(/[^a-z0-9]+/gi, '') || 'txt';
  return `${safePrefix}-${stamp}.${safeExtension}`;
}
