/**
 * searchEngine.ts — Zero-dependency BM25 conversation search.
 *
 * Builds an in-memory inverted index over messages and answers ranked queries
 * with phrase support ("exact words"), filters (from:alex, channel:#dev,
 * after:2026-12-01) and highlighted snippets. Designed for local-first search
 * across thousands of messages without any external dependency.
 */

export interface SearchDocument {
  id: string;
  text: string;
  author?: string | null;
  channel?: string | null;
  timestamp?: number | null;
}

export interface SearchOptions {
  limit?: number;
  author?: string;
  channel?: string;
  since?: number;
  until?: number;
  now?: number;
  recencyBoost?: boolean;
}

export interface SearchHit {
  id: string;
  score: number;
  matchedTerms: string[];
  snippet: string;
  document: SearchDocument;
}

export interface SearchResult {
  query: string;
  hits: SearchHit[];
  totalMatched: number;
  tookMs: number;
  suggestions: string[];
  parsed: ParsedQuery;
}

export interface ParsedQuery {
  terms: string[];
  phrases: string[];
  filters: {
    author: string | null;
    channel: string | null;
    since: number | null;
    until: number | null;
  };
}

interface Posting {
  docIndex: number;
  termFrequency: number;
  positions: number[];
}

export interface SearchIndex {
  documents: SearchDocument[];
  postings: Map<string, Posting[]>;
  documentFrequency: Map<string, number>;
  documentLengths: number[];
  averageDocumentLength: number;
  vocabulary: string[];
  builtAt: number;
}

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'but', 'by', 'for', 'if', 'in', 'into', 'is', 'it', 'no', 'not',
  'of', 'on', 'or', 'such', 'that', 'the', 'their', 'then', 'there', 'these', 'they', 'this', 'to', 'was',
  'will', 'with', 'we', 'you', 'your', 'our', 'i', 'me', 'my', 'he', 'she', 'them', 'from', 'have', 'has',
]);

const BM25_K1 = 1.4;
const BM25_B = 0.75;

/**
 * Tokenizes text into lowercase search terms. Very small tokens and common
 * function words are removed unless they are digits.
 */
export function searchTokenize(text: string): string[] {
  const raw = text.toLowerCase().match(/[a-z0-9][a-z0-9_'-]*/g) ?? [];
  const tokens: string[] = [];
  for (const token of raw) {
    const cleaned = token.replace(/^['-]+|['-]+$/g, '');
    if (cleaned.length === 0) continue;
    if (cleaned.length === 1 && !/\d/.test(cleaned)) continue;
    if (STOP_WORDS.has(cleaned)) continue;
    tokens.push(cleaned);
  }
  return tokens;
}

/**
 * Light suffix stripping so "reviews", "reviewing" and "reviewed" share a stem.
 */
export function stemTerm(token: string): string {
  if (token.length <= 3 || /\d/.test(token)) return token;
  if (token.endsWith('ies') && token.length > 4) return `${token.slice(0, -3)}y`;
  if (token.endsWith('sses')) return token.slice(0, -2);
  if (token.endsWith('ing') && token.length > 5) return token.slice(0, -3);
  if (token.endsWith('ed') && token.length > 4) return token.slice(0, -2);
  if (token.endsWith('es') && token.length > 4) return token.slice(0, -2);
  if (token.endsWith('s') && !token.endsWith('ss') && !token.endsWith('is') && token.length > 3) return token.slice(0, -1);
  return token;
}

/**
 * Builds the inverted index. Documents are scanned once; positions are stored
 * per term for phrase matching and highlight generation.
 */
export function createSearchIndex(documents: SearchDocument[]): SearchIndex {
  const postings = new Map<string, Posting[]>();
  const documentFrequency = new Map<string, number>();
  const documentLengths: number[] = [];
  let totalLength = 0;

  documents.forEach((document, docIndex) => {
    const tokens = searchTokenize(`${document.text} ${document.author ?? ''} ${document.channel ?? ''}`);
    documentLengths.push(tokens.length);
    totalLength += tokens.length;

    const termPositions = new Map<string, number[]>();
    tokens.forEach((token, position) => {
      const stem = stemTerm(token);
      const list = termPositions.get(stem) ?? [];
      list.push(position);
      termPositions.set(stem, list);
    });

    for (const [term, positions] of termPositions.entries()) {
      const list = postings.get(term) ?? [];
      list.push({ docIndex, termFrequency: positions.length, positions });
      postings.set(term, list);
      documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    }
  });

  return {
    documents,
    postings,
    documentFrequency,
    documentLengths,
    averageDocumentLength: documents.length > 0 ? totalLength / documents.length : 0,
    vocabulary: [...postings.keys()].sort(),
    builtAt: Date.now(),
  };
}

function parseDateBoundary(value: string): number | null {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = Date.parse(`${trimmed}T00:00:00Z`);
    return Number.isNaN(parsed) ? null : parsed;
  }
  if (/^\d{10}$/.test(trimmed)) return Number(trimmed) * 1000;
  if (/^\d{13}$/.test(trimmed)) return Number(trimmed);
  return null;
}

/**
 * Parses a query expression into stemmed terms, quoted phrases and filters:
 *   `from:alex`, `author:alex`, `channel:#dev`, `after:2026-12-01`, `before:2026-12-10`
 */
export function parseQuery(query: string): ParsedQuery {
  const phrases: string[] = [];
  const filters: ParsedQuery['filters'] = { author: null, channel: null, since: null, until: null };
  let remainder = query.trim();

  // Extract quoted phrases first.
  remainder = remainder.replace(/"([^"]+)"/g, (_match, phrase: string) => {
    const normalized = phrase.trim();
    if (normalized) phrases.push(normalized.toLowerCase());
    return ' ';
  });

  const terms: string[] = [];
  for (const token of remainder.split(/\s+/).filter(Boolean)) {
    const colon = token.indexOf(':');
    if (colon > 0) {
      const key = token.slice(0, colon).toLowerCase();
      const value = token.slice(colon + 1).trim();
      if (!value) continue;
      if (key === 'from' || key === 'author') {
        filters.author = value.replace(/^@/, '').toLowerCase();
        continue;
      }
      if (key === 'channel' || key === 'in') {
        filters.channel = value.replace(/^#/, '').toLowerCase();
        continue;
      }
      if (key === 'after' || key === 'since') {
        filters.since = parseDateBoundary(value);
        continue;
      }
      if (key === 'before' || key === 'until') {
        filters.until = parseDateBoundary(value);
        continue;
      }
    }
    for (const piece of searchTokenize(token)) {
      const stem = stemTerm(piece);
      if (!terms.includes(stem)) terms.push(stem);
    }
  }

  for (const phrase of phrases) {
    for (const piece of searchTokenize(phrase)) {
      const stem = stemTerm(piece);
      if (!terms.includes(stem)) terms.push(stem);
    }
  }

  return { terms, phrases, filters };
}

function idf(index: SearchIndex, term: string): number {
  const df = index.documentFrequency.get(term) ?? 0;
  const total = index.documents.length;
  if (df === 0 || total === 0) return 0;
  return Math.log(1 + (total - df + 0.5) / (df + 0.5));
}

function phraseMatches(index: SearchIndex, docIndex: number, phrase: string): boolean {
  const phraseTokens = searchTokenize(phrase).map(stemTerm);
  if (phraseTokens.length === 0) return true;
  const first = phraseTokens[0]!;
  const postings = index.postings.get(first) ?? [];
  const posting = postings.find((entry) => entry.docIndex === docIndex);
  if (!posting) return false;

  for (const startPosition of posting.positions) {
    let cursor = startPosition;
    let matched = true;
    for (let offset = 1; offset < phraseTokens.length; offset += 1) {
      const token = phraseTokens[offset]!;
      const nextPostings = index.postings.get(token) ?? [];
      const nextPosting = nextPostings.find((entry) => entry.docIndex === docIndex);
      if (!nextPosting || !nextPosting.positions.includes(cursor + 1)) {
        matched = false;
        break;
      }
      cursor += 1;
    }
    if (matched) return true;
  }
  return false;
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        (current[j - 1] ?? 0) + 1,
        (previous[j] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost
      );
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}

/**
 * Returns close vocabulary matches for a term (used for "did you mean" hints).
 */
export function suggestTerms(index: SearchIndex, term: string, limit = 3): string[] {
  const scored: Array<{ word: string; distance: number }> = [];
  for (const word of index.vocabulary) {
    if (word === term) continue;
    if (Math.abs(word.length - term.length) > 2) continue;
    if (word.startsWith(term) && term.length >= 2) {
      scored.push({ word, distance: 0.5 });
      continue;
    }
    const distance = levenshtein(term, word);
    if (distance <= 2) scored.push({ word, distance });
  }
  return scored
    .sort((a, b) => a.distance - b.distance || a.word.localeCompare(b.word))
    .slice(0, limit)
    .map((entry) => entry.word);
}

function documentMatchesFilters(document: SearchDocument, filters: ParsedQuery['filters']): boolean {
  if (filters.author) {
    const author = (document.author ?? '').toLowerCase();
    if (!author.includes(filters.author)) return false;
  }
  if (filters.channel) {
    const channel = (document.channel ?? '').toLowerCase().replace(/^#/, '');
    if (!channel.includes(filters.channel)) return false;
  }
  if (filters.since !== null) {
    if (document.timestamp === null || document.timestamp === undefined || document.timestamp < filters.since) return false;
  }
  if (filters.until !== null) {
    if (document.timestamp === null || document.timestamp === undefined || document.timestamp > filters.until) return false;
  }
  return true;
}

/**
 * Builds a highlighted snippet around the first matching term in the document.
 * Matches are wrapped in `**double asterisks**` for downstream markdown use.
 */
export function buildSnippet(text: string, matchedTerms: string[], phrases: string[], maxLength = 180): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  if (compact.length <= maxLength) return highlightMatches(compact, matchedTerms, phrases);

  const lower = compact.toLowerCase();
  let firstIndex = -1;
  for (const phrase of phrases) {
    const idx = lower.indexOf(phrase.toLowerCase());
    if (idx >= 0 && (firstIndex === -1 || idx < firstIndex)) firstIndex = idx;
  }
  for (const term of matchedTerms) {
    const idx = lower.indexOf(term.toLowerCase());
    if (idx >= 0 && (firstIndex === -1 || idx < firstIndex)) firstIndex = idx;
  }
  if (firstIndex === -1) {
    return `${compact.slice(0, maxLength - 1).trimEnd()}…`;
  }

  const start = Math.max(0, firstIndex - Math.floor(maxLength / 3));
  const end = Math.min(compact.length, start + maxLength);
  const slice = compact.slice(start, end);
  const prefixed = start > 0 ? `…${slice}` : slice;
  const suffixed = end < compact.length ? `${prefixed}…` : prefixed;
  return highlightMatches(suffixed, matchedTerms, phrases);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightMatches(text: string, matchedTerms: string[], phrases: string[]): string {
  const needles = [...phrases, ...matchedTerms]
    .filter((value) => value.length >= 2)
    .sort((a, b) => b.length - a.length);
  if (needles.length === 0) return text;

  const pattern = new RegExp(`(${needles.map(escapeRegExp).join('|')})`, 'gi');
  return text.replace(pattern, '**$1**');
}

/**
 * Executes a BM25-ranked search over the index.
 */
export function searchIndex(index: SearchIndex, query: string, options: SearchOptions = {}): SearchResult {
  const started = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const parsed = parseQuery(query);
  const limit = Math.max(1, options.limit ?? 20);
  const authorFilter = options.author?.toLowerCase();
  const channelFilter = options.channel?.replace(/^#/, '').toLowerCase();
  const filters: ParsedQuery['filters'] = {
    author: parsed.filters.author ?? authorFilter ?? null,
    channel: parsed.filters.channel ?? channelFilter ?? null,
    since: parsed.filters.since ?? options.since ?? null,
    until: parsed.filters.until ?? options.until ?? null,
  };

  if (parsed.terms.length === 0 && parsed.phrases.length === 0) {
    const hasFilter = filters.author !== null || filters.channel !== null || filters.since !== null || filters.until !== null;
    const filterHits: SearchHit[] = hasFilter
      ? index.documents
          .map((document, docIndex) => ({ document, docIndex }))
          .filter(({ document }) => documentMatchesFilters(document, filters))
          .slice(0, limit)
          .map(({ document }) => ({
            id: document.id,
            score: 1,
            matchedTerms: [],
            snippet: buildSnippet(document.text, [], []),
            document,
          }))
      : [];
    const tookMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started;
    return {
      query,
      hits: filterHits,
      totalMatched: filterHits.length,
      tookMs: Math.max(0, Math.round(tookMs * 100) / 100),
      suggestions: [],
      parsed: { ...parsed, filters },
    };
  }

  const candidateScores = new Map<number, { score: number; terms: Set<string> }>();

  for (const term of parsed.terms) {
    const postings = index.postings.get(term) ?? [];
    const termIdf = idf(index, term);
    for (const posting of postings) {
      const document = index.documents[posting.docIndex];
      if (!document || !documentMatchesFilters(document, filters)) continue;

      const docLength = index.documentLengths[posting.docIndex] ?? 1;
      const norm = 1 - BM25_B + BM25_B * (docLength / Math.max(1, index.averageDocumentLength));
      const tfComponent = (posting.termFrequency * (BM25_K1 + 1)) / (posting.termFrequency + BM25_K1 * norm);
      let contribution = termIdf * tfComponent;

      // Reward matches in the author/channel metadata for filtered lookups.
      if (filters.author && (document.author ?? '').toLowerCase().includes(filters.author)) contribution *= 1.15;

      const existing = candidateScores.get(posting.docIndex) ?? { score: 0, terms: new Set<string>() };
      existing.score += contribution;
      existing.terms.add(term);
      candidateScores.set(posting.docIndex, existing);
    }
  }

  // Phrase queries act as a strong filter/bonus.
  if (parsed.phrases.length > 0) {
    for (const [docIndex, entry] of [...candidateScores.entries()]) {
      const allPhrasesMatch = parsed.phrases.every((phrase) => phraseMatches(index, docIndex, phrase));
      const document = index.documents[docIndex];
      if (!document || !allPhrasesMatch || !documentMatchesFilters(document, filters)) {
        candidateScores.delete(docIndex);
        continue;
      }
      entry.score *= 1.8;
      entry.terms.add(parsed.phrases.join(' '));
    }
  }

  // "OR" fallback: when no single document contains every term, results still
  // surface partial matches ranked lower (BM25 already sums per-term scores).
  const termCoverage = parsed.terms.length;
  const scored: SearchHit[] = [];
  for (const [docIndex, entry] of candidateScores.entries()) {
    const document = index.documents[docIndex];
    if (!document) continue;

    const coverage = termCoverage > 0 ? (entry.terms.size - parsed.phrases.length) / termCoverage : 1;
    let score = entry.score * (0.55 + 0.45 * Math.max(0, Math.min(1, coverage)));

    if (options.recencyBoost && typeof document.timestamp === 'number' && typeof options.now === 'number') {
      const ageDays = Math.max(0, (options.now - document.timestamp) / 86_400_000);
      score *= 1 + 0.25 * Math.exp(-ageDays / 3);
    }

    const matchedTerms = [...entry.terms];
    scored.push({
      id: document.id,
      score: Math.round(score * 10000) / 10000,
      matchedTerms,
      snippet: buildSnippet(document.text, parsed.terms, parsed.phrases),
      document,
    });
  }

  scored.sort((a, b) => b.score - a.score || (b.document.timestamp ?? 0) - (a.document.timestamp ?? 0));

  const suggestions: string[] = [];
  for (const term of parsed.terms) {
    if ((index.documentFrequency.get(term) ?? 0) === 0) {
      suggestions.push(...suggestTerms(index, term, 2));
    }
  }

  const totalMatched = scored.length;
  const hits = scored.slice(0, limit);
  const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - started;

  return {
    query,
    hits,
    totalMatched,
    tookMs: Math.max(0, Math.round(elapsed * 100) / 100),
    suggestions: [...new Set(suggestions)].slice(0, 4),
    parsed: { ...parsed, filters },
  };
}

/**
 * Convenience helper: index a list of messages and search them immediately.
 */
export function searchMessages(
  documents: SearchDocument[],
  query: string,
  options: SearchOptions = {}
): SearchResult {
  const index = createSearchIndex(documents);
  return searchIndex(index, query, options);
}

/**
 * Returns the top n most distinctive terms in a document collection (TF-IDF),
 * useful for tag clouds and thread titles.
 */
export function topTerms(index: SearchIndex, limit = 10): Array<{ term: string; weight: number }> {
  const scores: Array<{ term: string; weight: number }> = [];
  for (const [term, df] of index.documentFrequency.entries()) {
    if (term.length < 3) continue;
    const weight = idf(index, term) * (1 + Math.log(1 + df));
    scores.push({ term, weight: Math.round(weight * 1000) / 1000 });
  }
  return scores.sort((a, b) => b.weight - a.weight || a.term.localeCompare(b.term)).slice(0, limit);
}
