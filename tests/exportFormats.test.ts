import { describe, it, expect } from 'vitest';
import {
  escapeCsvField,
  toCsv,
  actionsToCsv,
  escapeIcsText,
  foldIcsLine,
  formatIcsDateTime,
  formatIcsDate,
  toIcsCalendar,
  actionRecordsToEvents,
  actionsToIcs,
  actionsToMarkdownChecklist,
  toSlackBlockKit,
  toJsonExport,
  exportFileName,
} from '../src/lib/exportFormats';
import { addActions, setActionStatus } from '../src/lib/actionItemStore';
import { parseConversation } from '../src/lib/conversationParser';
import { triageConversation } from '../src/lib/heuristicTriage';

const NOW = new Date(2026, 11, 15, 10, 0, 0).getTime();
const BASE_ACTIONS = addActions(
  [],
  [
    { task: 'Review PR #402, "critical" patch', assignee: 'You', priority: 'P1', dueAt: Date.UTC(2026, 11, 15, 16, 0, 0), deadlineText: '4:00 PM today' },
    { task: 'Prepare rollback note', assignee: 'Alex', priority: 'P0', dueAt: Date.UTC(2026, 11, 16, 9, 30, 0) },
    { task: 'Backlog grooming (no due date)', assignee: 'Maya', priority: 'P2' },
  ],
  NOW
).records;

describe('exportFormats — CSV', () => {
  it('escapes CSV fields per RFC 4180', () => {
    expect(escapeCsvField('simple')).toBe('simple');
    expect(escapeCsvField('a,b')).toBe('"a,b"');
    expect(escapeCsvField('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvField('line1\nline2')).toBe('"line1\nline2"');
    expect(escapeCsvField(null)).toBe('');
    expect(escapeCsvField(42)).toBe('42');
    expect(escapeCsvField(true)).toBe('true');
    expect(escapeCsvField({ a: 1 })).toBe('"{""a"":1}"');
  });

  it('serialises rows with column ordering and optional BOM', () => {
    const csv = toCsv([{ name: 'Alex', role: 'SRE' }, { name: 'Sarah', role: 'Lead' }], { columns: ['role', 'name'] });
    expect(csv.split('\r\n')[0]).toBe('role,name');
    expect(csv.split('\r\n')[1]).toBe('SRE,Alex');
    expect(toCsv([{ a: 1 }], { bom: true }).startsWith('\uFEFF')).toBe(true);
    expect(toCsv([])).toBe('');
  });

  it('exports action records to CSV', () => {
    const csv = actionsToCsv(BASE_ACTIONS);
    const lines = csv.split('\r\n');
    expect(lines[0]).toContain('task,assignee,priority,status');
    expect(lines.length).toBe(4);
    expect(csv).toContain('"Review PR #402, ""critical"" patch"');
    expect(csv).toContain('2026-12-15T16:00:00.000Z');
  });
});

describe('exportFormats — iCalendar', () => {
  it('escapes ICS text and folds long lines', () => {
    expect(escapeIcsText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
    const long = 'SUMMARY:' + 'x'.repeat(200);
    const folded = foldIcsLine(long);
    const parts = folded.split('\r\n');
    expect(parts.length).toBeGreaterThan(2);
    expect(parts.every((part) => part.length <= 75)).toBe(true);
    expect(parts[1]?.startsWith(' ')).toBe(true);
    expect(foldIcsLine('SHORT:ok')).toBe('SHORT:ok');
  });

  it('formats ICS UTC date-times and dates', () => {
    const ms = Date.UTC(2026, 11, 15, 16, 5, 9);
    expect(formatIcsDateTime(ms)).toBe('20261215T160509Z');
    expect(formatIcsDate(ms)).toBe('20261215');
  });

  it('generates a valid VCALENDAR with timed and all-day events', () => {
    const ics = toIcsCalendar(
      [
        {
          uid: 'evt-1@catchup.local',
          title: 'PR Review; critical, please',
          start: Date.UTC(2026, 11, 15, 16, 0, 0),
          end: Date.UTC(2026, 11, 15, 16, 30, 0),
          description: 'Line one\nLine two',
          location: 'Zoom',
          url: 'https://example.com/pr/402',
        },
        {
          uid: 'evt-2@catchup.local',
          title: 'Release day',
          start: Date.UTC(2026, 11, 18, 0, 0, 0),
          allDay: true,
        },
      ],
      { calendarName: 'War Room', now: NOW }
    );

    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR')).toBe(true);
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics.match(/BEGIN:VEVENT/g)?.length).toBe(2);
    expect(ics).toContain('UID:evt-1@catchup.local');
    expect(ics).toContain('DTSTART:20261215T160000Z');
    expect(ics).toContain('DTEND:20261215T163000Z');
    expect(ics).toContain('SUMMARY:PR Review\\; critical\\, please');
    expect(ics).toContain('DESCRIPTION:Line one\\nLine two');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261218');
    expect(ics).toContain('DTEND;VALUE=DATE:20261219');
    expect(ics).toContain('X-WR-CALNAME:War Room');
    expect(ics.split('\r\n').every((line) => line.length <= 76)).toBe(true);
  });

  it('converts action records to events, skipping undated and closed items', () => {
    const done = setActionStatus(BASE_ACTIONS, BASE_ACTIONS[1]!.id, 'done', NOW);
    const events = actionRecordsToEvents(done);
    expect(events.length).toBe(1);
    expect(events[0]?.title).toContain('[P1] Review PR #402');
    expect(actionRecordsToEvents([{ ...BASE_ACTIONS[2]! }]).length).toBe(0);

    const ics = actionsToIcs(BASE_ACTIONS, { now: NOW });
    expect(ics).toContain('SUMMARY:[P1] Review PR #402\\, "critical" patch');
    expect(ics).toContain('CatchUp Action Items');
  });

  it('returns an empty string when no events have due dates', () => {
    expect(actionsToIcs([BASE_ACTIONS[2]!])).toBe('');
    expect(toIcsCalendar([])).toContain('END:VCALENDAR');
  });
});

describe('exportFormats — Markdown, Slack & JSON', () => {
  const report = triageConversation(
    parseConversation(
      [
        '[10:14 AM] Alex: 🚨 Production Redis latency spiked to 450ms.',
        '[10:16 AM] Sarah: @You please review PR #402 before 4:00 PM today.',
        '[10:22 AM] Sarah: Decision: We will increase pool size to 50.',
      ].join('\n'),
      { referenceDate: new Date(2026, 11, 15, 12, 0, 0) }
    )
  );

  it('renders markdown checklists reflecting completion', () => {
    const checked = setActionStatus(BASE_ACTIONS, BASE_ACTIONS[0]!.id, 'done', NOW);
    const markdown = actionsToMarkdownChecklist(checked);
    expect(markdown).toContain('- [x] Review PR #402');
    expect(markdown).toContain('- [ ] Prepare rollback note');
    expect(markdown).toContain('**Alex** · P0');
    expect(actionsToMarkdownChecklist([], true)).toBe('_No action items._');
    expect(actionsToMarkdownChecklist([BASE_ACTIONS[2]!], false)).toBe('- [ ] Backlog grooming (no due date)');
  });

  it('builds a Slack Block Kit payload', () => {
    const payload = toSlackBlockKit(report, { channel: '#war-room' });
    expect(payload.mrkdwn).toBe(true);
    expect(Array.isArray(payload.blocks)).toBe(true);
    const types = payload.blocks.map((block) => block.type);
    expect(types[0]).toBe('header');
    expect(types[types.length - 1]).toBe('actions');
    expect(types).toContain('section');
    expect(types).toContain('divider');
    expect(payload.text).toContain('CatchUp Triage');
    expect(JSON.stringify(payload.blocks)).toContain('PR #402');

    const header = payload.blocks[0] as { text: { text: string } };
    expect(header.text.text.length).toBeLessThanOrEqual(150);
    for (const block of payload.blocks) {
      if (block.type === 'section') {
        const text = (block.text as { text: string }).text;
        expect(text.length).toBeLessThanOrEqual(2900);
      }
    }
  });

  it('serialises JSON defensively and builds export filenames', () => {
    const circular: Record<string, unknown> = { name: 'catchup' };
    circular.self = circular;
    const json = toJsonExport(circular);
    expect(json).toContain('[Circular]');
    expect(toJsonExport({ ok: true }, false)).toBe('{"ok":true}');
    expect(exportFileName('War Room Digest!!', '.md', NOW)).toBe('war-room-digest-20261215-1000.md');
    expect(exportFileName('', '', NOW)).toBe('catchup-20261215-1000.txt');
  });
});
