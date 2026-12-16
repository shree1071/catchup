import { describe, it, expect } from 'vitest';
import {
  parseClockTime,
  resolveTimestamp,
  normalizeAuthor,
  extractMentions,
  extractLinks,
  extractTags,
  extractCodeBlocks,
  isSystemMessage,
  isBotAuthor,
  detectPlatform,
  parseConversation,
  parseSlackExport,
  computeConversationStats,
  canonicalizeLink,
  isQuestionText,
} from '../src/lib/conversationParser';

describe('conversationParser — primitives', () => {
  it('parses clock labels with and without meridiem', () => {
    expect(parseClockTime('10:14 AM')).toEqual({ hours: 10, minutes: 14 });
    expect(parseClockTime('4:30pm')).toEqual({ hours: 16, minutes: 30 });
    expect(parseClockTime('12:00 AM')).toEqual({ hours: 0, minutes: 0 });
    expect(parseClockTime('12:00 PM')).toEqual({ hours: 12, minutes: 0 });
    expect(parseClockTime('23:05')).toEqual({ hours: 23, minutes: 5 });
    expect(parseClockTime('13:00 PM')).toBeNull();
    expect(parseClockTime('not a time')).toBeNull();
    expect(parseClockTime('10:99')).toBeNull();
  });

  it('resolves ISO, relative and clock timestamps deterministically', () => {
    const ref = new Date(2026, 11, 15, 12, 0, 0); // Dec 15 2026, local noon
    expect(resolveTimestamp('2026-12-15T10:14:00Z', ref)).toBe(Date.parse('2026-12-15T10:14:00Z'));
    expect(resolveTimestamp('1765800000', ref)).toBe(1765800000 * 1000);

    const today = resolveTimestamp('Today 9:05 AM', ref);
    expect(today).toBe(new Date(2026, 11, 15, 9, 5, 0, 0).getTime());

    const yesterday = resolveTimestamp('Yesterday 4:30 PM', ref);
    expect(yesterday).toBe(new Date(2026, 11, 14, 16, 30, 0, 0).getTime());

    const monthDay = resolveTimestamp('Dec 10, 8:00 AM', ref);
    expect(monthDay).toBe(new Date(2026, 11, 10, 8, 0, 0, 0).getTime());

    const dayFirst = resolveTimestamp('3 Dec 2026 18:45', ref);
    expect(dayFirst).toBe(new Date(2026, 11, 3, 18, 45, 0, 0).getTime());

    expect(resolveTimestamp('garbage', ref)).toBeNull();
    expect(resolveTimestamp(null, ref)).toBeNull();
  });

  it('normalizes author tokens including roles and emails', () => {
    expect(normalizeAuthor('Alex (SRE)')).toMatchObject({ name: 'Alex', role: 'SRE' });
    expect(normalizeAuthor('@sarah_dev')).toMatchObject({ name: 'sarah_dev', handle: 'sarah_dev' });
    expect(normalizeAuthor('Sarah Connor <sarah@acme.io>')).toMatchObject({ name: 'Sarah Connor' });
    expect(normalizeAuthor('DevOps-Bot')).toMatchObject({ name: 'DevOps-Bot' });
  });

  it('extracts mentions, links, hashtags and code blocks', () => {
    const text = [
      'Hey @Alex and @sarah_dev, please review https://github.com/acme/repo/pull/402.',
      'Also check `npm run build` and #release-notes #hackathon-war-room.',
      '```json',
      '{"ok": true}',
      '```',
      'Ignore email bob@example.com',
    ].join('\n');

    expect(extractMentions(text)).toEqual(['alex', 'sarah_dev']);
    expect(extractLinks(text)).toEqual(['https://github.com/acme/repo/pull/402']);
    expect(extractTags(text)).toEqual(['#release-notes', '#hackathon-war-room']);
    expect(extractCodeBlocks(text)).toContain('npm run build');
    expect(extractCodeBlocks(text).some((b) => b.includes('"ok": true'))).toBe(true);
  });

  it('classifies system and bot authors', () => {
    expect(isSystemMessage('Microsoft Teams', 'Alex joined the chat')).toBe(true);
    expect(isSystemMessage('Alex', 'Alex joined the team')).toBe(true);
    expect(isSystemMessage('Alex', 'Please review the incident timeline')).toBe(false);
    expect(isBotAuthor('DevOps-Bot')).toBe(true);
    expect(isBotAuthor('PagerDuty')).toBe(true);
    expect(isBotAuthor('Alex')).toBe(false);
  });

  it('detects platform flavours', () => {
    expect(detectPlatform('[10:14 AM] Alex (SRE): hi')).toBe('slack');
    expect(detectPlatform('**Alex** [10:14 AM]: hi')).toBe('discord');
    expect(detectPlatform('10:14 AM - Alex: hi')).toBe('teams');
    expect(detectPlatform('just a free form line')).toBe('plain');
  });

  it('canonicalizes tracking links', () => {
    expect(canonicalizeLink('https://Example.com/path/?utm_source=x&b=2#frag')).toBe('https://example.com/path?b=2');
    expect(canonicalizeLink('not a url')).toBe('not a url');
  });

  it('detects questions vs statements', () => {
    expect(isQuestionText('Should we roll back?')).toBe(true);
    expect(isQuestionText('Can anyone review the PR')).toBe(true);
    expect(isQuestionText('Ship it at 4 PM')).toBe(false);
  });
});

describe('conversationParser — transcripts', () => {
  const teamsTranscript = [
    '[10:14 AM] Alex (SRE): 🚨 Production Redis latency spiked to 450ms.',
    '[10:16 AM] Sarah (DevLead): @You please check the connection pool limit in staging.',
    '[10:18 AM] DevOps-Bot: Alert: 142 error 500 responses in last 5m.',
    '[10:20 AM] Alex: Killed the bad query.',
    'CPU back down to 34%.',
    '  👍 3  🎉 1',
    '[10:22 AM] Sarah: Decision: increase pool size to 50.',
  ].join('\n');

  it('parses a Teams transcript with continuation lines and reactions', () => {
    const ref = new Date(2026, 11, 15, 12, 0, 0);
    const messages = parseConversation(teamsTranscript, { referenceDate: ref });

    expect(messages.length).toBe(5);
    expect(messages[0]?.author).toBe('Alex');
    expect(messages[0]?.timeLabel).toBe('10:14 AM');
    expect(messages[0]?.timestamp).toBe(new Date(2026, 11, 15, 10, 14, 0, 0).getTime());

    const alexFollowUp = messages[3];
    expect(alexFollowUp?.text).toContain('Killed the bad query.');
    expect(alexFollowUp?.text).toContain('CPU back down to 34%.');
    expect(alexFollowUp?.reactions.length).toBe(2);
    expect(alexFollowUp?.reactions[0]).toMatchObject({ emoji: '👍', count: 3 });

    const bot = messages[2];
    expect(bot?.isBot).toBe(true);

    const mention = messages[1];
    expect(mention?.mentions).toContain('you');
  });

  it('parses Slack-style transcripts and Discord bold headers', () => {
    const slack = parseConversation('[9:00 AM] @jordan: Anyone seen the deploy?', {
      referenceDate: new Date(2026, 11, 15, 12, 0, 0),
    });
    expect(slack.length).toBe(1);
    expect(slack[0]?.author).toBe('jordan');
    expect(slack[0]?.isSystem).toBe(false);

    const discord = parseConversation('**Maya** [2:05 PM]: Weekly sync tomorrow at 10 AM!', {
      referenceDate: new Date(2026, 11, 15, 12, 0, 0),
    });
    expect(discord.length).toBe(1);
    expect(discord[0]?.author).toBe('Maya');
    expect(discord[0]?.timeLabel).toBe('2:05 PM');
  });

  it('falls back to plain mode for unformatted text', () => {
    const plain = parseConversation('First note\nSecond note\n\nThird note', {
      platform: 'plain',
      defaultAuthor: 'Operator',
    });
    expect(plain.length).toBe(3);
    expect(plain.every((m) => m.author === 'Operator')).toBe(true);
  });

  it('keeps multi-line code fences intact', () => {
    const transcript = [
      '[10:00 AM] Alex: Here is the stack trace:',
      '```',
      'Error: ECONNREFUSED 127.0.0.1:5432',
      '  at Pool.connect (/app/db.js:42:9)',
      '```',
      '[10:01 AM] Sarah: On it.',
    ].join('\n');
    const messages = parseConversation(transcript);
    expect(messages.length).toBe(2);
    expect(messages[0]?.text).toContain('ECONNREFUSED');
    expect(messages[0]?.codeBlocks.length).toBe(1);
  });

  it('parses Slack API exports with user lookup and reactions', () => {
    const exported = parseSlackExport(
      [
        {
          type: 'message',
          user: 'U1',
          text: 'Deploy is green :rocket:',
          ts: '1765800000.000100',
          reactions: [{ name: 'tada', count: 2, users: ['U2', 'U3'] }],
        },
        { type: 'message', user: 'U2', text: 'Great, shipping now', ts: '1765800060.000200', thread_ts: '1765800000.000100' },
        { type: 'message', user: 'U3', text: '' },
      ],
      { userLookup: { U1: 'Alex', U2: 'Sarah' }, channel: '#releases' }
    );

    expect(exported.length).toBe(2);
    expect(exported[0]?.author).toBe('Alex');
    expect(exported[0]?.channel).toBe('#releases');
    expect(exported[0]?.timestamp).toBe(1765800000 * 1000);
    expect(exported[0]?.reactions[0]).toMatchObject({ emoji: 'tada', count: 2 });
    expect(exported[1]?.replyTo).toBe('1765800000.000100');
  });

  it('computes conversation statistics', () => {
    const ref = new Date(2026, 11, 15, 12, 0, 0);
    const messages = parseConversation(teamsTranscript, { referenceDate: ref });
    const stats = computeConversationStats(messages);

    expect(stats.totalMessages).toBe(5);
    expect(stats.participantCount).toBe(3);
    expect(stats.participants).toContain('Alex');
    expect(stats.participants).toContain('Sarah');
    expect(stats.timeSpanMinutes).toBe(8);
    expect(stats.mentionCount).toBeGreaterThanOrEqual(1);
    expect(stats.busiestAuthor?.author).toBe('Alex');
    expect(stats.averageWordsPerMessage).toBeGreaterThan(0);
  });
});
