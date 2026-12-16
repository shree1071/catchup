import { describe, it, expect } from 'vitest';
import {
  searchTokenize,
  stemTerm,
  createSearchIndex,
  parseQuery,
  suggestTerms,
  buildSnippet,
  searchIndex,
  searchMessages,
  topTerms,
  type SearchDocument,
} from '../src/lib/searchEngine';

const DOCS: SearchDocument[] = [
  {
    id: 'm1',
    text: 'Production Redis latency spiked to 450ms. Connection pool exhausted on node 4.',
    author: 'Alex',
    channel: '#war-room',
    timestamp: new Date(2026, 11, 15, 10, 14, 0).getTime(),
  },
  {
    id: 'm2',
    text: 'Please review PR #402 before 4:00 PM today. The billing migration depends on it.',
    author: 'Sarah',
    channel: '#release',
    timestamp: new Date(2026, 11, 15, 10, 24, 0).getTime(),
  },
  {
    id: 'm3',
    text: 'Billing migration applied and verified on staging. Deployment looks healthy.',
    author: 'Alex',
    channel: '#release',
    timestamp: new Date(2026, 11, 16, 9, 0, 0).getTime(),
  },
  {
    id: 'm4',
    text: 'Lunch was great, see everyone tomorrow at the coffee shop.',
    author: 'Maya',
    channel: '#social',
    timestamp: new Date(2026, 11, 14, 12, 0, 0).getTime(),
  },
];

const INDEX = createSearchIndex(DOCS);

describe('searchEngine — tokenizer & query parsing', () => {
  it('tokenizes, removes stop words and stems', () => {
    expect(searchTokenize('The deployments are reviewing PRs')).toEqual(['deployments', 'reviewing', 'prs']);
    expect(stemTerm('reviews')).toBe('review');
    expect(stemTerm('reviewing')).toBe('review');
    expect(stemTerm('migrations')).toBe('migration');
    expect(stemTerm('policies')).toBe('policy');
    expect(stemTerm('402')).toBe('402');
  });

  it('parses filters, quoted phrases and terms', () => {
    const parsed = parseQuery('from:alex channel:#release "billing migration" after:2026-12-15 before:2026-12-18 deploy');
    expect(parsed.filters.author).toBe('alex');
    expect(parsed.filters.channel).toBe('release');
    expect(parsed.filters.since).toBe(Date.parse('2026-12-15T00:00:00Z'));
    expect(parsed.filters.until).toBe(Date.parse('2026-12-18T00:00:00Z'));
    expect(parsed.phrases).toEqual(['billing migration']);
    expect(parsed.terms).toContain('deploy');
    expect(parsed.terms).toContain('migration');

    const empty = parseQuery('   ');
    expect(empty.terms).toEqual([]);
  });
});

describe('searchEngine — indexing & ranking', () => {
  it('builds an inverted index with vocabulary', () => {
    expect(INDEX.documents.length).toBe(4);
    expect(INDEX.vocabulary).toContain('redis');
    expect(INDEX.vocabulary).toContain('migration');
    expect(INDEX.documentFrequency.get('migration')).toBe(2);
    expect(INDEX.averageDocumentLength).toBeGreaterThan(0);
  });

  it('ranks the most relevant document first', () => {
    const result = searchIndex(INDEX, 'billing migration');
    expect(result.hits.length).toBeGreaterThanOrEqual(2);
    expect(result.hits[0]?.id).toBe('m3');
    expect(result.hits[0]?.score).toBeGreaterThan(result.hits[1]?.score ?? 0);
    expect(result.hits[0]?.snippet).toContain('**');
    expect(result.tookMs).toBeGreaterThanOrEqual(0);
    expect(result.totalMatched).toBe(result.hits.length);
  });

  it('supports author and channel filters', () => {
    const byAlex = searchIndex(INDEX, 'from:alex');
    expect(byAlex.hits.length).toBe(2);
    expect(byAlex.hits.every((hit) => hit.document.author === 'Alex')).toBe(true);

    const inRelease = searchIndex(INDEX, 'channel:#release migration');
    expect(inRelease.hits.length).toBe(2);
    expect(inRelease.hits.every((hit) => hit.document.channel === '#release')).toBe(true);

    const optionFiltered = searchIndex(INDEX, 'migration', { author: 'sarah' });
    expect(optionFiltered.hits.length).toBe(1);
    expect(optionFiltered.hits[0]?.id).toBe('m2');
  });

  it('filters by time window', () => {
    const window = searchIndex(INDEX, 'after:2026-12-16 billing');
    expect(window.hits.length).toBe(1);
    expect(window.hits[0]?.id).toBe('m3');

    const before = searchIndex(INDEX, 'before:2026-12-15 lunch');
    expect(before.hits.length).toBe(1);
    expect(before.hits[0]?.id).toBe('m4');
  });

  it('enforces phrase adjacency', () => {
    const phrase = searchIndex(INDEX, '"billing migration"');
    expect(phrase.hits.length).toBe(2);
    expect(phrase.hits.every((hit) => hit.id === 'm2' || hit.id === 'm3')).toBe(true);

    const noMatch = searchIndex(INDEX, '"migration billing"');
    expect(noMatch.hits.length).toBe(0);
  });

  it('boosts recent documents when requested', () => {
    const now = new Date(2026, 11, 17, 0, 0, 0).getTime();
    const boosted = searchIndex(INDEX, 'staging', { recencyBoost: true, now });
    expect(boosted.hits[0]?.id).toBe('m3');
    const plain = searchIndex(INDEX, 'billing');
    expect(plain.hits.length).toBe(2);
  });

  it('respects limit and handles empty or missing queries', () => {
    expect(searchIndex(INDEX, 'billing', { limit: 1 }).hits.length).toBe(1);
    const empty = searchIndex(INDEX, '');
    expect(empty.hits).toEqual([]);
    expect(empty.totalMatched).toBe(0);

    const missing = searchIndex(INDEX, 'kubernetes');
    expect(missing.hits).toEqual([]);
    expect(missing.suggestions.length).toBeGreaterThanOrEqual(0);
  });

  it('suggests spelling corrections', () => {
    const suggestions = suggestTerms(INDEX, 'migraton');
    expect(suggestions).toContain('migration');
    expect(suggestTerms(INDEX, 'redis', 2)).not.toContain('redis');
  });

  it('builds highlighted snippets', () => {
    const short = buildSnippet('Deploy the billing service now', ['billing'], []);
    expect(short).toBe('Deploy the **billing** service now');
    const long = 'x'.repeat(300) + ' billing migration ' + 'y'.repeat(300);
    const snippet = buildSnippet(long, ['billing'], ['billing migration'], 80);
    expect(snippet).toContain('**billing migration**');
    expect(snippet.length).toBeLessThan(140);
  });

  it('offers one-shot search and top terms', () => {
    const result = searchMessages(DOCS, 'redis pool');
    expect(result.hits[0]?.id).toBe('m1');
    const terms = topTerms(INDEX, 5);
    expect(terms.length).toBe(5);
    expect(terms.every((entry) => entry.weight > 0)).toBe(true);
  });
});
