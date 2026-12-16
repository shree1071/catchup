/**
 * digestBuilder.ts — Executive digest composer for CatchUp triage reports.
 *
 * Turns a `TriageReport` into a polished, channel-ready brief available as
 * Markdown (for Notion / Teams / Slack), plain text (for email) or JSON (for
 * further automation). Every section is optional and size-capped so digests
 * stay readable even for noisy incident channels.
 */

import { parseConversation, type ParseOptions } from './conversationParser';
import {
  formatTriageReport,
  triageConversation,
  type TriageReport,
  type UrgencyTier,
} from './heuristicTriage';

export interface DigestOptions {
  title?: string;
  channel?: string;
  generatedAt?: number;
  author?: string;
  includeSignals?: boolean;
  includeQuestions?: boolean;
  includeParticipants?: boolean;
  includeMetricsFooter?: boolean;
  maxActions?: number;
  maxDecisions?: number;
  maxMentions?: number;
  maxDeadlines?: number;
  maxQuestions?: number;
}

export interface DigestSection {
  id: string;
  heading: string;
  body: string;
  itemCount: number;
}

export interface DigestMetadata {
  channel: string;
  generatedAt: number;
  urgency: UrgencyTier;
  score: number;
  confidence: number;
  counts: TriageReport['counts'];
}

export interface BuiltDigest {
  title: string;
  markdown: string;
  plain: string;
  json: string;
  sections: DigestSection[];
  metadata: DigestMetadata;
}

const URGENCY_BADGE: Record<UrgencyTier, string> = {
  P0: '🔴 P0 — Critical',
  P1: '🟠 P1 — High',
  P2: '🟡 P2 — Moderate',
  P3: '🟢 P3 — Low',
};

const PRIORITY_EMOJI: Record<string, string> = { P0: '🔴', P1: '🟠', P2: '🟡' };

/**
 * Escapes pipe characters and newlines so free text is safe inside a
 * GitHub-flavoured Markdown table cell.
 */
export function escapeMarkdownCell(value: string | null | undefined): string {
  return (value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Renders a Markdown table from headers and already-stringified rows.
 * Cell contents are escaped automatically.
 */
export function formatDigestTable(headers: string[], rows: string[][]): string {
  if (headers.length === 0) return '';
  const head = `| ${headers.map(escapeMarkdownCell).join(' | ')} |`;
  const divider = `| ${headers.map(() => '---').join(' | ')} |`;
  const body = rows.map((row) => `| ${headers.map((_, i) => escapeMarkdownCell(row[i] ?? '')).join(' | ')} |`);
  return [head, divider, ...body].join('\n');
}

function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function buildTldrSection(report: TriageReport): DigestSection {
  const lines = report.summary.map((line) => `- ${line}`);
  lines.push(`- **Urgency:** ${URGENCY_BADGE[report.urgency]} (score ${report.score}/100, confidence ${Math.round(report.confidence * 100)}%)`);
  lines.push(`- **Why:** ${report.reason}`);
  return { id: 'tldr', heading: 'TL;DR', body: lines.join('\n'), itemCount: report.summary.length };
}

function buildDecisionsSection(report: TriageReport, max: number): DigestSection {
  const decisions = report.decisions.slice(0, max);
  if (decisions.length === 0) {
    return { id: 'decisions', heading: 'Decisions', body: '_No decisions recorded in this conversation._', itemCount: 0 };
  }
  const body = decisions.map((decision, index) => `${index + 1}. ${decision.text}`).join('\n');
  return { id: 'decisions', heading: 'Decisions', body, itemCount: decisions.length };
}

function buildActionsSection(report: TriageReport, max: number): DigestSection {
  const actions = report.actions.slice(0, max);
  if (actions.length === 0) {
    return { id: 'actions', heading: 'Action Items', body: '_No action items detected._', itemCount: 0 };
  }
  const rows = actions.map((action) => [
    `${PRIORITY_EMOJI[action.priority] ?? ''} ${action.priority}`.trim(),
    action.task,
    action.assignee,
    action.deadlineText ?? '—',
  ]);
  const table = formatDigestTable(['Priority', 'Task', 'Owner', 'Due'], rows);
  const hidden = report.actions.length - actions.length;
  const footer = hidden > 0 ? `\n\n_…and ${hidden} more action item${hidden === 1 ? '' : 's'} in the full board._` : '';
  return { id: 'actions', heading: 'Action Items', body: `${table}${footer}`, itemCount: actions.length };
}

function buildMentionsSection(report: TriageReport, max: number): DigestSection {
  const mentions = report.mentions.slice(0, max);
  if (mentions.length === 0) {
    return { id: 'mentions', heading: 'Mentions of You', body: '_No direct mentions found._', itemCount: 0 };
  }
  const badge: Record<string, string> = { high: '🔴', medium: '🟠', low: '🟡' };
  const body = mentions
    .map((mention) => `- ${badge[mention.urgency] ?? '•'} **${mention.author}**: ${mention.message}`)
    .join('\n');
  return { id: 'mentions', heading: 'Mentions of You', body, itemCount: mentions.length };
}

function buildDeadlinesSection(report: TriageReport, max: number): DigestSection {
  const deadlines = report.deadlines.slice(0, max);
  if (deadlines.length === 0) {
    return { id: 'deadlines', heading: 'Deadlines', body: '_No explicit deadlines detected._', itemCount: 0 };
  }
  const rows = deadlines.map((deadline) => [deadline.title, deadline.dueText, deadline.urgency]);
  return {
    id: 'deadlines',
    heading: 'Deadlines',
    body: formatDigestTable(['Item', 'Due', 'Urgency'], rows),
    itemCount: deadlines.length,
  };
}

function buildQuestionsSection(report: TriageReport, max: number): DigestSection {
  const questions = report.questions.slice(0, max);
  if (questions.length === 0) {
    return { id: 'questions', heading: 'Open Questions', body: '_No questions were detected._', itemCount: 0 };
  }
  const body = questions
    .map(
      (question) =>
        `- ${question.answered ? '✅' : '❓'} **${question.author}**: ${question.text}${
          question.answered ? ` _(answered by ${question.answeredBy ?? 'someone'})_` : ' _(still open)_'
        }`
    )
    .join('\n');
  return { id: 'questions', heading: 'Open Questions', body, itemCount: questions.length };
}

function buildSignalsSection(report: TriageReport): DigestSection {
  if (report.signals.length === 0) {
    return { id: 'signals', heading: 'Signal Breakdown', body: '_No escalation signals detected._', itemCount: 0 };
  }
  const grouped = new Map<string, { count: number; weight: number }>();
  for (const signal of report.signals) {
    const current = grouped.get(signal.kind) ?? { count: 0, weight: 0 };
    grouped.set(signal.kind, { count: current.count + 1, weight: Math.round((current.weight + signal.weight) * 10) / 10 });
  }
  const rows = [...grouped.entries()]
    .sort((a, b) => b[1].weight - a[1].weight)
    .map(([kind, info]) => [kind, String(info.count), String(info.weight)]);
  return {
    id: 'signals',
    heading: 'Signal Breakdown',
    body: formatDigestTable(['Signal', 'Count', 'Weight'], rows),
    itemCount: report.signals.length,
  };
}

function buildParticipantsSection(report: TriageReport): DigestSection {
  const body =
    report.participants.length > 0
      ? report.participants.map((participant) => `\`${participant}\``).join(', ')
      : '_No participants detected._';
  return { id: 'participants', heading: 'Participants', body, itemCount: report.participants.length };
}

/**
 * Composes the full digest from a pre-computed triage report.
 */
export function buildDigest(report: TriageReport, options: DigestOptions = {}): BuiltDigest {
  const generatedAt = options.generatedAt ?? Date.now();
  const channel = options.channel ?? 'conversation';
  const title = options.title ?? `CatchUp Digest — ${channel} (${formatDate(generatedAt)})`;
  const maxActions = options.maxActions ?? 8;
  const maxDecisions = options.maxDecisions ?? 6;
  const maxMentions = options.maxMentions ?? 5;
  const maxDeadlines = options.maxDeadlines ?? 6;
  const maxQuestions = options.maxQuestions ?? 6;

  const sections: DigestSection[] = [
    buildTldrSection(report),
    buildDecisionsSection(report, maxDecisions),
    buildActionsSection(report, maxActions),
  ];

  if (report.mentions.length > 0 || options.includeQuestions) sections.push(buildMentionsSection(report, maxMentions));
  if (report.deadlines.length > 0 || options.includeQuestions) sections.push(buildDeadlinesSection(report, maxDeadlines));
  if (options.includeQuestions) sections.push(buildQuestionsSection(report, maxQuestions));
  if (options.includeSignals) sections.push(buildSignalsSection(report));
  if (options.includeParticipants) sections.push(buildParticipantsSection(report));

  const headerLines: string[] = [`# ${title}`, ''];
  const metaParts = [
    `**Urgency:** ${URGENCY_BADGE[report.urgency]}`,
    `**Score:** ${report.score}/100`,
    `**Messages:** ${report.counts.messages}`,
    `**Generated:** ${formatDate(generatedAt)} ${formatTime(generatedAt)}`,
  ];
  if (options.author) metaParts.push(`**Prepared by:** ${options.author}`);
  headerLines.push(metaParts.join(' · '));

  const bodyParts = sections.map((section) => `## ${section.heading}\n\n${section.body}`);
  const footer = options.includeMetricsFooter
    ? `---\n_Generated locally by CatchUp's deterministic triage engine. Confidential data never left this device._`
    : '';

  const markdown = [headerLines.join('\n'), ...bodyParts, footer].filter(Boolean).join('\n\n');
  const plain = `${title}\n${'='.repeat(title.length)}\n\n${sections
    .map((section) => `${section.heading.toUpperCase()}\n${section.body.replace(/\*\*/g, '').replace(/`/g, '')}`)
    .join('\n\n')}\n\n${formatTriageReport(report)}`;

  const metadata: DigestMetadata = {
    channel,
    generatedAt,
    urgency: report.urgency,
    score: report.score,
    confidence: report.confidence,
    counts: report.counts,
  };

  const json = JSON.stringify(
    {
      title,
      metadata,
      sections: sections.map((section) => ({ id: section.id, heading: section.heading, itemCount: section.itemCount, body: section.body })),
      report,
    },
    null,
    2
  );

  return { title, markdown, plain, json, sections, metadata };
}

/**
 * End-to-end convenience: parse raw text, triage it and build a digest.
 */
export function buildDigestFromTranscript(
  raw: string,
  options: DigestOptions & ParseOptions = {}
): { digest: BuiltDigest; report: TriageReport } {
  const messages = parseConversation(raw, options);
  const report = triageConversation(messages, {
    targetHandle: 'you',
    maxActions: options.maxActions ? Math.max(options.maxActions, 12) : undefined,
  });
  const digest = buildDigest(report, options);
  return { digest, report };
}

/**
 * Wraps a digest into a Slack-friendly single-message string that respects
 * the 3,000-character section text limit by truncating the body cleanly.
 */
export function toSlackMessage(digest: BuiltDigest, maxLength = 2800): string {
  const text = `${digest.title}\n\n${digest.markdown.replace(/^# .*\n+/, '')}`;
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

/**
 * Produces a compact one-paragraph summary suitable for notification previews.
 */
export function toNotificationPreview(report: TriageReport, maxLength = 160): string {
  const parts: string[] = [`[${report.urgency}]`];
  if (report.actions.length > 0) parts.push(`${report.actions.length} action${report.actions.length === 1 ? '' : 's'}`);
  if (report.decisions.length > 0) parts.push(`${report.decisions.length} decision${report.decisions.length === 1 ? '' : 's'}`);
  if (report.mentions.length > 0) parts.push(`${report.mentions.length} mention${report.mentions.length === 1 ? '' : 's'}`);
  const headline = report.summary[0] ?? 'Conversation triaged';
  const preview = `${parts.join(' · ')} — ${headline}`;
  return preview.length <= maxLength ? preview : `${preview.slice(0, maxLength - 1).trimEnd()}…`;
}
