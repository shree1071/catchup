import { describe, it, expect } from 'vitest';
import { parseConversation } from '../src/lib/conversationParser';
import { triageConversation } from '../src/lib/heuristicTriage';
import {
  escapeMarkdownCell,
  formatDigestTable,
  buildDigest,
  buildDigestFromTranscript,
  toSlackMessage,
  toNotificationPreview,
} from '../src/lib/digestBuilder';

const TRANSCRIPT = [
  '[10:14 AM] Alex (SRE): 🚨 Production Redis latency spiked to 450ms. Connection pool exhausted on node 4.',
  '[10:16 AM] Sarah (DevLead): @Alex kill long-running queries now. @You please check the connection pool limit in staging.',
  '[10:18 AM] DevOps-Bot: Alert: 142 error 500 responses in last 5m.',
  '[10:20 AM] Alex: Killed the bad query. CPU back down to 34%.',
  '[10:22 AM] Sarah: Decision: We will increase pool size to 50 and disable analytics endpoint during peak hours.',
  '[10:24 AM] Sarah: @You need your PR review on #402 before 4:00 PM today so we can tag v2.4.',
  '[10:25 AM] Alex: I will prepare a rollback note for the postmortem.',
].join('\n');

const REF = new Date(2026, 11, 15, 12, 0, 0);
const MESSAGES = parseConversation(TRANSCRIPT, { referenceDate: REF });
const REPORT = triageConversation(MESSAGES);

describe('digestBuilder — markdown primitives', () => {
  it('escapes markdown table cells', () => {
    expect(escapeMarkdownCell('a | b\nc')).toBe('a \\| b c');
    expect(escapeMarkdownCell(null)).toBe('');
    expect(escapeMarkdownCell('  spaced   text ')).toBe('spaced text');
  });

  it('renders GitHub-flavoured tables', () => {
    const table = formatDigestTable(['Task', 'Owner'], [['Review | PR', 'You'], ['Fix bug', 'Alex']]);
    const lines = table.split('\n');
    expect(lines.length).toBe(4);
    expect(lines[0]).toBe('| Task | Owner |');
    expect(lines[1]).toBe('| --- | --- |');
    expect(lines[2]).toContain('Review \\| PR');
    expect(formatDigestTable([], [])).toBe('');
  });
});

describe('digestBuilder — composed digests', () => {
  it('builds markdown, plain and JSON variants', () => {
    const digest = buildDigest(REPORT, {
      title: 'War Room Digest',
      channel: '#hackathon-war-room',
      generatedAt: REF.getTime(),
      includeSignals: true,
      includeQuestions: true,
      includeParticipants: true,
      includeMetricsFooter: true,
    });

    expect(digest.title).toBe('War Room Digest');
    expect(digest.markdown).toContain('# War Room Digest');
    expect(digest.markdown).toContain('**Urgency:**');
    expect(digest.markdown).toContain('## TL;DR');
    expect(digest.markdown).toContain('## Decisions');
    expect(digest.markdown).toContain('## Action Items');
    expect(digest.markdown).toContain('| Priority | Task | Owner | Due |');
    expect(digest.markdown).toContain('## Mentions of You');
    expect(digest.markdown).toContain('## Deadlines');
    expect(digest.markdown).toContain('## Open Questions');
    expect(digest.markdown).toContain('## Signal Breakdown');
    expect(digest.markdown).toContain('## Participants');
    expect(digest.markdown).toContain('Confidential data never left this device');

    expect(digest.plain).toContain('War Room Digest');
    expect(digest.plain).toContain('ACTION ITEMS');
    expect(digest.plain).not.toContain('**');

    const parsed = JSON.parse(digest.json) as { title: string; metadata: { channel: string; urgency: string }; sections: unknown[] };
    expect(parsed.title).toBe('War Room Digest');
    expect(parsed.metadata.channel).toBe('#hackathon-war-room');
    expect(Object.keys(parsed.metadata)).toContain('urgency');
    expect(Array.isArray(parsed.sections)).toBe(true);

    expect(digest.metadata.generatedAt).toBe(REF.getTime());
    expect(digest.metadata.urgency).toBe(REPORT.urgency);
    expect(digest.sections.length).toBeGreaterThanOrEqual(5);
  });

  it('caps section sizes and shows overflow hints', () => {
    const digest = buildDigest(REPORT, { maxActions: 1, maxDecisions: 0 });
    const actionsSection = digest.sections.find((section) => section.id === 'actions');
    expect(actionsSection?.itemCount).toBe(1);
    expect(actionsSection?.body).toContain('more action item');
    const decisionsSection = digest.sections.find((section) => section.id === 'decisions');
    expect(decisionsSection?.itemCount).toBe(0);
    expect(decisionsSection?.body).toContain('No decisions recorded');
  });

  it('runs the full transcript → digest pipeline', () => {
    const { digest, report } = buildDigestFromTranscript(TRANSCRIPT, {
      referenceDate: REF,
      channel: '#war-room',
      generatedAt: REF.getTime(),
      includeQuestions: true,
    });
    expect(report.counts.messages).toBe(7);
    expect(digest.metadata.channel).toBe('#war-room');
    expect(digest.markdown).toContain('CatchUp Digest');
    expect(digest.markdown).toContain('#402');
  });

  it('handles an empty report with placeholder sections', () => {
    const empty = buildDigest(triageConversation([]), { channel: '#quiet', generatedAt: REF.getTime() });
    expect(empty.markdown).toContain('_No action items detected._');
    expect(empty.markdown).toContain('_No decisions recorded');
    expect(empty.sections.find((section) => section.id === 'tldr')?.itemCount).toBeGreaterThan(0);
  });

  it('produces Slack-length-limited and notification previews', () => {
    const digest = buildDigestFromTranscript(TRANSCRIPT, { referenceDate: REF, channel: '#war-room', generatedAt: REF.getTime() }).digest;
    const slack = toSlackMessage(digest, 400);
    expect(slack.length).toBeLessThanOrEqual(401);
    expect(slack).toContain('CatchUp Digest');

    const preview = toNotificationPreview(REPORT, 90);
    expect(preview.length).toBeLessThanOrEqual(90);
    expect(preview).toContain('[P');
    expect(toNotificationPreview(triageConversation([]), 200)).toContain('[P3]');
  });
});
