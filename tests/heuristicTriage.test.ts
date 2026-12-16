import { describe, it, expect } from 'vitest';
import {
  tokenize,
  jaccardSimilarity,
  extractActionItems,
  extractDecisions,
  extractMentions,
  extractQuestions,
  extractDeadlines,
  collectSignals,
  scoreUrgency,
  triageConversation,
  triageRawTranscript,
  formatTriageReport,
} from '../src/lib/heuristicTriage';
import { parseConversation } from '../src/lib/conversationParser';

const INCIDENT_TRANSCRIPT = [
  '[10:14 AM] Alex (SRE): 🚨 Production Redis latency spiked to 450ms. Connection pool exhausted on node 4.',
  '[10:16 AM] Sarah (DevLead): @Alex kill long-running queries now. @You please check the connection pool limit in staging.',
  '[10:18 AM] DevOps-Bot: Alert: 142 error 500 responses in last 5m.',
  '[10:20 AM] Alex: Killed the bad query. CPU back down to 34%.',
  '[10:22 AM] Sarah: Decision: We will increase pool size to 50 and disable analytics endpoint during peak hours.',
  '[10:24 AM] Sarah: @You need your PR review on #402 before 4:00 PM today so we can tag v2.4.',
  '[10:25 AM] Alex: I will prepare a rollback note for the postmortem.',
].join('\n');

const CASUAL_TRANSCRIPT = [
  '[2:00 PM] Jordan: Hey team, lunch was great!',
  '[2:05 PM] Maya: Agreed! Weekly sync tomorrow morning at 10 AM.',
  '[2:08 PM] Leo: Sounds good, see everyone tomorrow.',
].join('\n');

describe('heuristicTriage — token utilities', () => {
  it('tokenizes and strips stop words', () => {
    const tokens = tokenize('Please review the PR before 4 PM today');
    expect(tokens).toContain('review');
    expect(tokens).toContain('today');
    expect(tokens).not.toContain('the');
    expect(tokens).not.toContain('before');
  });

  it('computes Jaccard similarity', () => {
    expect(jaccardSimilarity('review the pull request today', 'review pull request today')).toBeGreaterThan(0.7);
    expect(jaccardSimilarity('deploy frontend hotfix', 'book team lunch')).toBe(0);
    expect(jaccardSimilarity('', '')).toBe(1);
  });
});

describe('heuristicTriage — extraction', () => {
  const messages = parseConversation(INCIDENT_TRANSCRIPT, {
    referenceDate: new Date(2026, 11, 15, 12, 0, 0),
  });

  it('extracts action items with assignees, priorities and deadlines', () => {
    const actions = extractActionItems(messages);
    expect(actions.length).toBeGreaterThanOrEqual(3);

    const reviewAction = actions.find((action) => /PR review|402|review/i.test(action.task));
    expect(reviewAction).toBeDefined();
    expect(reviewAction?.assignee).toBe('You');
    expect(reviewAction?.priority).toBe('P1');
    expect(reviewAction?.deadlineText).toContain('4:00 PM');

    expect(actions.some((action) => action.assignee === 'Alex')).toBe(true);
    expect(actions.some((action) => action.priority === 'P0')).toBe(true);
  });

  it('deduplicates near-identical action items', () => {
    const duplicated = parseConversation(
      [
        '[9:00 AM] Sarah: @You please review the incident postmortem before EOD.',
        '[9:01 AM] Alex: @You please review the incident postmortem before EOD.',
      ].join('\n')
    );
    const actions = extractActionItems(duplicated);
    expect(actions.length).toBe(1);
  });

  it('extracts decisions and ignores decision questions', () => {
    const decisions = extractDecisions(messages);
    expect(decisions.length).toBeGreaterThanOrEqual(1);
    expect(decisions[0]?.text).toMatch(/increase pool size/i);

    const questionOnly = parseConversation('[9:00 AM] Alex: Should we decide on the pool size?');
    expect(extractDecisions(questionOnly).length).toBe(0);
  });

  it('extracts direct mentions of @You with urgency', () => {
    const mentions = extractMentions(messages);
    expect(mentions.length).toBe(2);
    expect(mentions.every((mention) => mention.handle === 'you')).toBe(true);
    expect(mentions.every((mention) => mention.urgency === 'high' || mention.urgency === 'medium')).toBe(true);
  });

  it('extracts questions and marks answered ones', () => {
    const qa = parseConversation(
      [
        '[9:00 AM] Alex: Is the staging cluster healthy?',
        '[9:02 AM] Sarah: Yes, the staging cluster is healthy now.',
        '[9:03 AM] Alex: Who owns the release checklist?',
      ].join('\n')
    );
    const questions = extractQuestions(qa);
    expect(questions.length).toBe(2);
    const first = questions.find((q) => /staging cluster/i.test(q.text));
    expect(first?.answered).toBe(true);
    expect(first?.answeredBy).toBe('Sarah');
    const open = questions.find((q) => /release checklist/i.test(q.text));
    expect(open?.answered).toBe(false);
    // Unanswered questions are surfaced first
    expect(questions[0]?.answered).toBe(false);
  });

  it('extracts deadlines with urgency buckets', () => {
    const deadlines = extractDeadlines(messages);
    expect(deadlines.length).toBeGreaterThanOrEqual(1);
    expect(deadlines[0]?.urgency).toBe('urgent');
    expect(deadlines.some((deadline) => /4:00 PM/i.test(deadline.dueText))).toBe(true);
  });
});

describe('heuristicTriage — scoring & reports', () => {
  it('scores an active incident as P0 and casual chat as low urgency', () => {
    const incident = triageRawTranscript(INCIDENT_TRANSCRIPT, {
      referenceDate: new Date(2026, 11, 15, 12, 0, 0),
    });
    expect(incident.report.urgency).toBe('P0');
    expect(incident.report.score).toBeGreaterThanOrEqual(65);
    expect(incident.report.confidence).toBeGreaterThan(0.5);
    expect(incident.report.reason).toContain('P0');

    const casual = triageRawTranscript(CASUAL_TRANSCRIPT, {
      referenceDate: new Date(2026, 11, 15, 12, 0, 0),
    });
    expect(['P2', 'P3']).toContain(casual.report.urgency);
    expect(casual.report.score).toBeLessThan(42);
  });

  it('returns a neutral report for an empty conversation', () => {
    const report = triageConversation([]);
    expect(report.urgency).toBe('P3');
    expect(report.score).toBe(0);
    expect(report.actions).toEqual([]);
    expect(report.decisions).toEqual([]);
    expect(report.counts.messages).toBe(0);
    expect(report.summary.length).toBeGreaterThan(0);
  });

  it('applies diminishing returns to repeated signals', () => {
    const messages = parseConversation(
      Array.from({ length: 8 }, (_, i) => `[10:0${i} AM] Alex: production outage again, everything is down!`).join('\n')
    );
    const signals = collectSignals(messages);
    const { score } = scoreUrgency(signals);
    expect(score).toBeLessThanOrEqual(100);
    expect(score).toBeGreaterThanOrEqual(70);
    expect(signals.length).toBeGreaterThan(8);
  });

  it('formats a readable triage report', () => {
    const { report } = triageRawTranscript(INCIDENT_TRANSCRIPT, {
      referenceDate: new Date(2026, 11, 15, 12, 0, 0),
    });
    const text = formatTriageReport(report);
    expect(text).toContain('[P0]');
    expect(text).toContain('ACTION ITEMS');
    expect(text).toContain('DECISIONS');
    expect(text).toContain('MENTIONS');
  });

  it('respects extraction limits', () => {
    const { report } = triageRawTranscript(INCIDENT_TRANSCRIPT, { maxActions: 1, maxDecisions: 0 });
    expect(report.actions.length).toBe(1);
    expect(report.decisions.length).toBe(0);
  });
});
