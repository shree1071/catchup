/**
 * heuristicTriage.ts — Deterministic, offline triage engine for CatchUp.
 *
 * Extracts decisions, action items, mentions, questions and deadlines from
 * normalized messages without any network or model dependency. When Groq or
 * Ollama are unavailable, this engine is the guaranteed local-first fallback.
 */

import {
  computeConversationStats,
  isQuestionText,
  parseConversation,
  type ParseOptions,
  type ParsedMessage,
} from './conversationParser';

export type UrgencyTier = 'P0' | 'P1' | 'P2' | 'P3';

export type SignalKind =
  | 'incident'
  | 'blocker'
  | 'deadline'
  | 'mention'
  | 'decision'
  | 'question'
  | 'approval'
  | 'risk'
  | 'customer'
  | 'exec';

export interface TriageSignal {
  id: string;
  kind: SignalKind;
  messageId: string;
  messageIndex: number;
  weight: number;
  label: string;
  evidence: string;
}

export interface ExtractedActionItem {
  id: string;
  task: string;
  assignee: string;
  priority: Exclude<UrgencyTier, 'P3'>;
  deadlineText: string | null;
  messageId: string;
  messageIndex: number;
  confidence: number;
  keywords: string[];
}

export interface ExtractedDecision {
  id: string;
  text: string;
  messageId: string;
  messageIndex: number;
  confidence: number;
}

export interface ExtractedMention {
  id: string;
  author: string;
  handle: string;
  message: string;
  messageId: string;
  messageIndex: number;
  urgency: 'high' | 'medium' | 'low';
}

export interface ExtractedQuestion {
  id: string;
  text: string;
  author: string;
  messageId: string;
  messageIndex: number;
  answered: boolean;
  answeredBy: string | null;
}

export interface ExtractedDeadline {
  id: string;
  title: string;
  dueText: string;
  messageId: string;
  messageIndex: number;
  urgency: 'urgent' | 'upcoming' | 'flexible';
}

export interface TriageOptions {
  targetHandle?: string;
  maxActions?: number;
  maxDecisions?: number;
  maxQuestions?: number;
  maxDeadlines?: number;
}

export interface TriageReport {
  urgency: UrgencyTier;
  score: number;
  confidence: number;
  reason: string;
  summary: string[];
  actions: ExtractedActionItem[];
  decisions: ExtractedDecision[];
  mentions: ExtractedMention[];
  questions: ExtractedQuestion[];
  deadlines: ExtractedDeadline[];
  signals: TriageSignal[];
  participants: string[];
  counts: {
    messages: number;
    actions: number;
    decisions: number;
    mentions: number;
    questions: number;
    openQuestions: number;
    deadlines: number;
  };
}

// ─── Signal Lexicons ─────────────────────────────────────────────────────────

interface LexiconEntry {
  pattern: RegExp;
  weight: number;
  label: string;
}

const INCIDENT_LEXICON: LexiconEntry[] = [
  { pattern: /\b(?:outage|unavailable|offline)\b/i, weight: 26, label: 'service availability incident' },
  { pattern: /\b(?:service|system|site|api|app|server|db|database|prod(?:uction)?|everything|it)\s+(?:is\s+|went\s+|goes\s+)?(?:down|offline|unavailable)\b/i, weight: 24, label: 'service reported down' },
  { pattern: /\b(prod|production)\b.{0,24}\b(error|fail|crash|incident|down|broken)\b/i, weight: 22, label: 'production failure' },
  { pattern: /\b(error\s*50[0234]|5xx|500 responses|502|503|504)\b/i, weight: 20, label: 'HTTP 5xx error storm' },
  { pattern: /\b(latency|timeout|timed out|unresponsive|slow)\b/i, weight: 12, label: 'latency or timeout symptom' },
  { pattern: /\b(cpu|memory|disk|pool)\b.{0,20}\b(spike|exhausted|full|maxed|saturated)\b/i, weight: 14, label: 'resource exhaustion' },
  { pattern: /\b(data loss|corrupt|breach|security incident|leak)\b/i, weight: 28, label: 'data or security incident' },
  { pattern: /(?:🚨|🔥)|\bcritical\b|\bsev[01]\b/i, weight: 16, label: 'explicit critical marker' },
];

const BLOCKER_LEXICON: LexiconEntry[] = [
  { pattern: /\b(blocked|blocker|blocks release|cannot proceed|can't proceed|stuck)\b/i, weight: 14, label: 'explicit blocker' },
  { pattern: /\b(rollback|revert|hotfix|incident commander)\b/i, weight: 12, label: 'rollback or hotfix required' },
  { pattern: /\b(dependency|waiting on|waiting for)\b/i, weight: 8, label: 'waiting on a dependency' },
];

const CUSTOMER_LEXICON: LexiconEntry[] = [
  { pattern: /\b(customer|client|tenant|enterprise account|SLA)\b/i, weight: 10, label: 'customer impact mentioned' },
  { pattern: /\b(churn|escalation|escalated|complaint)\b/i, weight: 12, label: 'customer escalation' },
];

const EXEC_LEXICON: LexiconEntry[] = [
  { pattern: /\b(CEO|CTO|VP|founder|leadership|board)\b/i, weight: 8, label: 'executive visibility' },
];

const RISK_LEXICON: LexiconEntry[] = [
  { pattern: /\b(risk|unsafe|vulnerability|CVE-\d{4}-\d+|compliance|audit)\b/i, weight: 10, label: 'risk or compliance flag' },
];

const ACTION_REQUEST_PATTERN =
  /\b(please|pls|need|needs|needed|can\s+you|could\s+you|would\s+you|kindly|make\s+sure|don'?t\s+forget|remember\s+to|action item|todo|to-?do|follow\s+up|take\s+care\s+of|own(s|ing)?\s+this)\b/i;

const ACTION_IMPERATIVE_PATTERN =
  /^(?:please\s+|pls\s+)?(check|verify|fix|review|deploy|update|merge|ship|send|share|prepare|draft|kill|restart|rollback|revert|patch|investigate|confirm|ping|email|schedule|book|test|run|create|add|remove|clean\s*up|follow\s+up|look\s+into|circle\s+back|sync\s+with|coordinate)\b/i;

const COMMITMENT_PATTERN =
  /\b(i\s+will|i'll|we\s+will|we'll|will\s+(?:fix|send|review|update|deploy|handle|take|check|prepare|share)|let\s+me|i'?m\s+on\s+it|on\s+it)\b/i;

const DECISION_PATTERN =
  /\b(decision\s*:|decided|agreed|approved|we\s+will\s+|we'll\s+|let'?s\s+(?:go\s+with|ship|use|adopt|merge)|concluded|finali[sz]ed|sign[-\s]?off|green\s*light|ship\s+it|consensus)\b/i;

const APPROVAL_PATTERN = /\b(approved|lgtm|looks good to me|sign[-\s]?off|ship\s+it)\b/i;

const DEADLINE_PATTERN =
  /\b(by|before|until|due|deadline|no later than|at the latest|eod|cob|end of day|tomorrow|tonight|today|this (?:morning|afternoon|evening|week)|next week|asap|immediately)\b[^.!?\n]{0,40}/i;

const EXTRACTED_DEADLINE_PATTERN =
  /\b(?:by|before|until|due(?:\s+by)?|no later than|at the latest)\s+([^.,;!\n]{2,48})/i;

const URGENT_WORDS = /\b(urgent|asap|immediately|now|today|eod|cob|critical|deadline|blocker|outage|down|hotfix)\b/i;

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'have', 'will', 'your', 'please', 'just', 'about',
  'into', 'over', 'after', 'before', 'they', 'them', 'then', 'than', 'when', 'what', 'where', 'which',
  'would', 'could', 'should', 'there', 'their', 'been', 'being', 'were', 'was', 'are', 'you', 'our',
  'can', 'not', 'but', 'all', 'any', 'has', 'had', 'his', 'her', 'its', 'who', 'how', 'why', 'need',
  'to', 'of', 'in', 'on', 'at', 'is', 'it', 'be', 'as', 'by', 'or', 'an', 'a', 'do', 'we', 'i', 'me',
]);

const TIER_THRESHOLDS: Array<{ tier: UrgencyTier; min: number }> = [
  { tier: 'P0', min: 65 },
  { tier: 'P1', min: 40 },
  { tier: 'P2', min: 18 },
  { tier: 'P3', min: 0 },
];

/** Splits text into lowercase alphanumeric tokens, dropping stop words. */
export function tokenize(text: string): string[] {
  const matches = text.toLowerCase().match(/[a-z0-9][a-z0-9_-]{1,}/g);
  if (!matches) return [];
  return matches.filter((token) => !STOP_WORDS.has(token));
}

/** Jaccard similarity between two token sets, in the range [0, 1]. */
export function jaccardSimilarity(a: string, b: string): number {
  const setA = new Set(tokenize(a));
  const setB = new Set(tokenize(b));
  if (setA.size === 0 && setB.size === 0) return 1;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function cleanBody(message: ParsedMessage): string {
  return message.text
    .replace(/\s+/g, ' ')
    .replace(/^(?:re:\s*)+/i, '')
    .trim();
}

function firstSentence(text: string, maxLength = 160): string {
  const trimmed = text.trim();
  const boundary = trimmed.search(/[.!?]\s/);
  const sentence = boundary > 12 ? trimmed.slice(0, boundary + 1) : trimmed;
  if (sentence.length <= maxLength) return sentence;
  return `${sentence.slice(0, maxLength - 1).trimEnd()}…`;
}

function matchLexicon(text: string, lexicon: LexiconEntry[]): LexiconEntry[] {
  const hits: LexiconEntry[] = [];
  for (const entry of lexicon) {
    if (entry.pattern.test(text)) hits.push(entry);
  }
  return hits;
}

// ─── Extraction ──────────────────────────────────────────────────────────────

/**
 * Extracts concrete action items from messages, resolving owners from explicit
 * @mentions, imperative phrasing, or commitments ("I will ...").
 */
export function extractActionItems(messages: ParsedMessage[], options: TriageOptions = {}): ExtractedActionItem[] {
  const targetHandle = (options.targetHandle ?? 'you').replace(/^@/, '').toLowerCase();
  const maxActions = options.maxActions ?? 12;
  const results: ExtractedActionItem[] = [];
  const seenTasks: string[] = [];

  for (const message of messages) {
    if (message.isSystem || message.isBot) continue;
    const body = cleanBody(message);
    if (!body) continue;

    const isRequest = ACTION_REQUEST_PATTERN.test(body);
    const isImperative = ACTION_IMPERATIVE_PATTERN.test(body.replace(/^@\S+\s*/g, ''));
    const isCommitment = COMMITMENT_PATTERN.test(body);
    if (!isRequest && !isImperative && !isCommitment) continue;

    // Ignore pure questions that are not requests for action.
    if (isQuestionText(body) && !/please|need|can you|could you|would you|kindly/i.test(body)) continue;

    const sentences = body.split(/(?<=[.!?])\s+/);
    for (const sentence of sentences) {
      const candidate = sentence.trim();
      if (candidate.length < 12) continue;
      // Recorded decisions are tracked separately from action items.
      if (/^decision\s*:/i.test(candidate)) continue;
      const actionable =
        ACTION_REQUEST_PATTERN.test(candidate) ||
        ACTION_IMPERATIVE_PATTERN.test(candidate.replace(/^@\S+\s*/g, '')) ||
        COMMITMENT_PATTERN.test(candidate);
      if (!actionable) continue;

      const dedupeScore = seenTasks.reduce((best, existing) => Math.max(best, jaccardSimilarity(existing, candidate)), 0);
      if (dedupeScore >= 0.72) continue;

      const assignee = resolveAssignee(candidate, message.author, targetHandle);
      const priority = classifyActionPriority(candidate);
      const due = extractDeadlineText(candidate);
      const keywords = tokenize(candidate).slice(0, 6);

      let confidence = 0.55;
      if (isRequest) confidence += 0.2;
      if (isImperative) confidence += 0.08;
      if (assignee !== 'Unassigned') confidence += 0.1;
      if (due) confidence += 0.07;

      seenTasks.push(candidate);
      results.push({
        id: `action-${message.index}-${results.length}`,
        task: firstSentence(stripDirectAddress(candidate), 180),
        assignee,
        priority,
        deadlineText: due,
        messageId: message.id,
        messageIndex: message.index,
        confidence: Math.min(0.98, Math.round(confidence * 100) / 100),
        keywords,
      });
    }
  }

  // Sort: P0 first, then by confidence, then by original order.
  const priorityRank: Record<string, number> = { P0: 0, P1: 1, P2: 2 };
  results.sort((a, b) => {
    const pa = priorityRank[a.priority] ?? 3;
    const pb = priorityRank[b.priority] ?? 3;
    if (pa !== pb) return pa - pb;
    if (b.confidence !== a.confidence) return b.confidence - a.confidence;
    return a.messageIndex - b.messageIndex;
  });

  return results.slice(0, maxActions);
}

function stripDirectAddress(text: string): string {
  return text
    .replace(/^@\S+\s*/g, '')
    .replace(/^(?:please|pls|kindly|hey|hi|team)[,\s]+/i, '')
    .trim();
}

function resolveAssignee(sentence: string, author: string, targetHandle: string): string {
  const mentionMatches = [...sentence.matchAll(/@([a-zA-Z0-9._-]{2,40})/g)].map((m) => (m[1] ?? '').toLowerCase());
  if (mentionMatches.includes(targetHandle) || mentionMatches.includes('you') || /\byou\b/i.test(sentence)) {
    if (/(please|need|your|you\s+(?:to|should|can|must)|can\s+you|could\s+you|would\s+you)/i.test(sentence) || mentionMatches.length > 0) {
      return 'You';
    }
  }

  const willMatch = sentence.match(/\b([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)\s+(?:will|is going to|is on it|is handling|will handle)\b/);
  if (willMatch?.[1]) return willMatch[1];

  const dealWithMatch = sentence.match(/\b([A-Z][a-zA-Z]+)\s+(?:please|pls|kindly)\b/);
  if (dealWithMatch?.[1]) return dealWithMatch[1]!;

  // "Sarah to prepare ..." or "@alex please ..." forms
  if (mentionMatches.length > 0) {
    const first = mentionMatches.find((handle) => handle !== 'you' && handle !== targetHandle) ?? mentionMatches[0]!;
    if (first && first !== 'you' && first !== targetHandle) {
      // Prefer the display casing from the sentence (e.g. "@Alex" -> "Alex").
      const display = sentence.match(new RegExp(`@(${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})\\b`, 'i'));
      if (display?.[1]) return display[1]!;
      return first.charAt(0).toUpperCase() + first.slice(1);
    }
  }

  const leadingName = sentence.match(/^@?([A-Z][a-zA-Z]{1,20})\b/);
  if (leadingName?.[1] && leadingName[1] !== 'Please' && leadingName[1] !== 'Can' && leadingName[1] !== 'Could') {
    return leadingName[1];
  }

  if (COMMITMENT_PATTERN.test(sentence)) return author;
  return 'Unassigned';
}

function classifyActionPriority(text: string): 'P0' | 'P1' | 'P2' {
  if (/\b(outage|production|down|rollback|revert|security|breach|data loss|hotfix|500|sev[01]|critical|asap|immediately)\b/i.test(text)) {
    return 'P0';
  }
  if (/\b(review|deadline|today|eod|cob|blocker|pr\b|merge|deploy|release|before\s+\d|priority|urgent|now)\b/i.test(text)) {
    return 'P1';
  }
  return 'P2';
}

function extractDeadlineText(text: string): string | null {
  const explicit = text.match(EXTRACTED_DEADLINE_PATTERN);
  if (explicit?.[1]) {
    return `${explicit[1].trim().replace(/[.,;]+$/, '')}`;
  }
  if (/\b(eod|cob|end of day)\b/i.test(text)) return 'End of day';
  if (/\b(today|tonight)\b/i.test(text)) return 'Today';
  if (/\b(tomorrow)\b/i.test(text)) return 'Tomorrow';
  if (/\basap\b/i.test(text)) return 'ASAP';
  return null;
}

/**
 * Extracts team decisions and approvals from the transcript.
 */
export function extractDecisions(messages: ParsedMessage[], options: TriageOptions = {}): ExtractedDecision[] {
  const maxDecisions = options.maxDecisions ?? 10;
  const decisions: ExtractedDecision[] = [];
  const seen: string[] = [];

  for (const message of messages) {
    if (message.isSystem || message.isBot) continue;
    const body = cleanBody(message);
    if (!body) continue;
    if (!DECISION_PATTERN.test(body)) continue;
    // Questions like "Should we decide?" are not decisions.
    if (isQuestionText(body)) continue;

    const sentence = body
      .split(/(?<=[.!?])\s+/)
      .find((part) => DECISION_PATTERN.test(part));
    if (!sentence) continue;
    const cleaned = sentence.replace(/^(?:decision\s*:\s*)/i, '').trim();
    if (cleaned.length < 8) continue;

    const similarity = seen.reduce((best, existing) => Math.max(best, jaccardSimilarity(existing, cleaned)), 0);
    if (similarity >= 0.75) continue;
    seen.push(cleaned);

    const confidenceBase = /^decision\s*:/i.test(body) ? 0.9 : APPROVAL_PATTERN.test(cleaned) ? 0.85 : 0.72;
    decisions.push({
      id: `decision-${message.index}-${decisions.length}`,
      text: firstSentence(cleaned, 200),
      messageId: message.id,
      messageIndex: message.index,
      confidence: confidenceBase,
    });
  }

  return decisions.slice(0, maxDecisions);
}

/**
 * Finds direct mentions of the target handle (default "@you") and grades their urgency.
 */
export function extractMentions(
  messages: ParsedMessage[],
  options: TriageOptions & { targetHandle?: string } = {}
): ExtractedMention[] {
  const targetHandle = (options.targetHandle ?? 'you').replace(/^@/, '').toLowerCase();
  if (!targetHandle) return [];
  const mentions: ExtractedMention[] = [];

  for (const message of messages) {
    if (message.isSystem) continue;
    const lower = message.text.toLowerCase();
    const isMentioned = message.mentions.includes(targetHandle) || lower.includes(`@${targetHandle}`);
    if (!isMentioned) continue;

    const urgency: ExtractedMention['urgency'] = URGENT_WORDS.test(message.text)
      ? 'high'
      : isQuestionText(message.text) || ACTION_REQUEST_PATTERN.test(message.text)
      ? 'medium'
      : 'low';

    mentions.push({
      id: `mention-${message.index}`,
      author: message.author,
      handle: targetHandle,
      message: firstSentence(cleanBody(message), 200),
      messageId: message.id,
      messageIndex: message.index,
      urgency,
    });
  }

  return mentions;
}

/**
 * Extracts open questions and estimates whether a later message answered them.
 */
export function extractQuestions(messages: ParsedMessage[], options: TriageOptions = {}): ExtractedQuestion[] {
  const maxQuestions = options.maxQuestions ?? 12;
  const questions: ExtractedQuestion[] = [];
  const answeredIds = new Set<string>();

  for (const message of messages) {
    if (message.isSystem) continue;
    if (!isQuestionText(message.text)) continue;
    const body = cleanBody(message);
    if (body.length < 6) continue;

    const questionTokens = tokenize(body).filter((token) => token.length > 3);
    let answeredBy: string | null = null;

    for (let lookahead = message.index + 1; lookahead < Math.min(messages.length, message.index + 6); lookahead += 1) {
      const candidate = messages[lookahead];
      if (!candidate || candidate.author === message.author || candidate.isSystem) continue;
      const overlap = questionTokens.filter((token) => tokenize(candidate.text).includes(token)).length;
      const isDirectReply = candidate.replyTo !== null || candidate.mentions.includes(message.author.toLowerCase());
      if (overlap >= 1 || isDirectReply || questionTokens.length === 0) {
        answeredBy = candidate.author;
        answeredIds.add(message.id);
        break;
      }
    }

    const entry: ExtractedQuestion = {
      id: `question-${message.index}`,
      text: firstSentence(body, 180),
      author: message.author,
      messageId: message.id,
      messageIndex: message.index,
      answered: answeredBy !== null,
      answeredBy,
    };
    questions.push(entry);
  }

  // Sort unanswered first so the UI highlights open loops.
  questions.sort((a, b) => Number(a.answered) - Number(b.answered) || a.messageIndex - b.messageIndex);
  void answeredIds;
  return questions.slice(0, maxQuestions);
}

/**
 * Extracts deadlines found in messages, with urgency derived from wording.
 */
export function extractDeadlines(messages: ParsedMessage[], options: TriageOptions = {}): ExtractedDeadline[] {
  const maxDeadlines = options.maxDeadlines ?? 10;
  const deadlines: ExtractedDeadline[] = [];

  for (const message of messages) {
    if (message.isSystem) continue;
    const body = cleanBody(message);
    if (!body) continue;
    if (!DEADLINE_PATTERN.test(body)) continue;

    const match = body.match(EXTRACTED_DEADLINE_PATTERN);
    const sentence = body.split(/(?<=[.!?])\s+/).find((part) => DEADLINE_PATTERN.test(part)) ?? body;
    const dueText = match?.[1]
      ? match[1].trim().replace(/[.,;]+$/, '')
      : /\b(eod|cob|end of day)\b/i.test(body)
      ? 'End of day'
      : /\btoday\b/i.test(body)
      ? 'Today'
      : /\btomorrow\b/i.test(body)
      ? 'Tomorrow'
      : 'Soon';

    const urgency: ExtractedDeadline['urgency'] = /\b(today|asap|immediately|urgent|eod|cob|tonight|before\s+\d|by\s+\d)\b/i.test(body)
      ? 'urgent'
      : /\b(tomorrow|this week|next week|upcoming)\b/i.test(body)
      ? 'upcoming'
      : 'flexible';

    const title = firstSentence(sentence.replace(EXTRACTED_DEADLINE_PATTERN, '').trim() || sentence, 120);
    const duplicate = deadlines.some((d) => d.messageIndex === message.index && d.dueText === dueText);
    if (duplicate) continue;

    deadlines.push({
      id: `deadline-${message.index}-${deadlines.length}`,
      title,
      dueText,
      messageId: message.id,
      messageIndex: message.index,
      urgency,
    });
  }

  const rank: Record<ExtractedDeadline['urgency'], number> = { urgent: 0, upcoming: 1, flexible: 2 };
  deadlines.sort((a, b) => rank[a.urgency] - rank[b.urgency] || a.messageIndex - b.messageIndex);
  return deadlines.slice(0, maxDeadlines);
}

// ─── Scoring ─────────────────────────────────────────────────────────────────

/**
 * Collects all weighted signals across the conversation.
 */
export function collectSignals(
  messages: ParsedMessage[],
  options: TriageOptions = {}
): TriageSignal[] {
  const signals: TriageSignal[] = [];
  const targetHandle = (options.targetHandle ?? 'you').replace(/^@/, '').toLowerCase();

  for (const message of messages) {
    if (message.isSystem) continue;
    const body = cleanBody(message);
    if (!body || body.length < 3) continue;

    const push = (kind: SignalKind, weight: number, label: string) => {
      signals.push({
        id: `signal-${message.index}-${signals.length}`,
        kind,
        messageId: message.id,
        messageIndex: message.index,
        weight,
        label,
        evidence: firstSentence(body, 140),
      });
    };

    for (const hit of matchLexicon(body, INCIDENT_LEXICON)) push('incident', hit.weight, hit.label);
    for (const hit of matchLexicon(body, BLOCKER_LEXICON)) push('blocker', hit.weight, hit.label);
    for (const hit of matchLexicon(body, CUSTOMER_LEXICON)) push('customer', hit.weight, hit.label);
    for (const hit of matchLexicon(body, EXEC_LEXICON)) push('exec', hit.weight, hit.label);
    for (const hit of matchLexicon(body, RISK_LEXICON)) push('risk', hit.weight, hit.label);

    if (DECISION_PATTERN.test(body) && !isQuestionText(body)) push('decision', 4, 'team decision recorded');
    if (message.mentions.includes(targetHandle)) push('mention', URGENT_WORDS.test(body) ? 14 : 8, `direct @${targetHandle} mention`);
    if (DEADLINE_PATTERN.test(body)) push('deadline', URGENT_WORDS.test(body) ? 10 : 6, 'deadline or time pressure');
    if (isQuestionText(body)) push('question', 2, 'open question');
    if (APPROVAL_PATTERN.test(body)) push('approval', 6, 'approval to proceed');
  }

  return signals;
}

export function scoreUrgency(signals: TriageSignal[]): { tier: UrgencyTier; score: number } {
  if (signals.length === 0) return { tier: 'P3', score: 0 };

  // Diminishing returns: repeated identical signal kinds contribute less each time.
  const kindCounts = new Map<string, number>();
  const msgCounts = new Map<number, number>();
  let raw = 0;

  for (const signal of signals) {
    const kindSeen = kindCounts.get(signal.kind) ?? 0;
    const msgSeen = msgCounts.get(signal.messageIndex) ?? 0;
    const kindFactor = kindSeen === 0 ? 1 : kindSeen === 1 ? 0.5 : 0.25;
    const msgFactor = msgSeen === 0 ? 1 : 0.6;
    raw += signal.weight * kindFactor * msgFactor;
    kindCounts.set(signal.kind, kindSeen + 1);
    msgCounts.set(signal.messageIndex, msgSeen + 1);
  }

  const score = Math.max(0, Math.min(100, Math.round(raw)));
  const tier = TIER_THRESHOLDS.find((entry) => score >= entry.min)?.tier ?? 'P3';
  return { tier, score };
}

function buildReason(tier: UrgencyTier, signals: TriageSignal[], actions: ExtractedActionItem[]): string {
  const topKinds = new Map<SignalKind, number>();
  for (const signal of signals) {
    topKinds.set(signal.kind, (topKinds.get(signal.kind) ?? 0) + signal.weight);
  }
  const strongest = [...topKinds.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([kind]) => KIND_LABELS[kind]);

  const p0Actions = actions.filter((action) => action.priority === 'P0').length;
  const parts: string[] = [];
  if (strongest.length > 0) parts.push(`Primary drivers: ${strongest.join(' and ')}.`);
  if (p0Actions > 0) parts.push(`${p0Actions} P0 action${p0Actions === 1 ? '' : 's'} detected.`);
  if (parts.length === 0) parts.push('No urgent signals detected in this conversation.');
  return `${tier} triage — ${parts.join(' ')}`;
}

const KIND_LABELS: Record<SignalKind, string> = {
  incident: 'active incident language',
  blocker: 'explicit blockers',
  deadline: 'time pressure',
  mention: 'direct mentions',
  decision: 'recorded decisions',
  question: 'open questions',
  approval: 'approval markers',
  risk: 'risk and compliance flags',
  customer: 'customer impact',
  exec: 'executive visibility',
};

/**
 * Runs the complete deterministic triage pipeline over parsed messages.
 */
export function triageConversation(messages: ParsedMessage[], options: TriageOptions = {}): TriageReport {
  const actions = extractActionItems(messages, options);
  const decisions = extractDecisions(messages, options);
  const mentions = extractMentions(messages, options);
  const questions = extractQuestions(messages, options);
  const deadlines = extractDeadlines(messages, options);
  const signals = collectSignals(messages, options);
  const { tier, score } = scoreUrgency(signals);
  const stats = computeConversationStats(messages);

  const openQuestions = questions.filter((question) => !question.answered).length;
  const confidence = Math.min(
    0.99,
    Math.round((0.45 + Math.min(signals.length, 12) * 0.03 + Math.min(actions.length, 5) * 0.04) * 100) / 100
  );

  const summary: string[] = [];
  summary.push(
    `${stats.humanMessages} messages from ${stats.participantCount} participant${stats.participantCount === 1 ? '' : 's'}${
      stats.timeSpanMinutes !== null ? ` across ${formatSpan(stats.timeSpanMinutes)}` : ''
    }.`
  );
  if (actions.length > 0) {
    const p0 = actions.filter((action) => action.priority === 'P0').length;
    summary.push(`${actions.length} action item${actions.length === 1 ? '' : 's'} captured${p0 > 0 ? ` (${p0} P0)` : ''}.`);
  }
  if (decisions.length > 0) summary.push(`${decisions.length} decision${decisions.length === 1 ? '' : 's'} reached.`);
  if (mentions.length > 0) summary.push(`${mentions.length} direct mention${mentions.length === 1 ? '' : 's'} need your attention.`);
  if (deadlines.length > 0) summary.push(`${deadlines.length} deadline${deadlines.length === 1 ? '' : 's'} detected.`);
  if (openQuestions > 0) summary.push(`${openQuestions} question${openQuestions === 1 ? '' : 's'} still unanswered.`);
  if (summary.length === 1) summary.push('Routine coordination with no urgent blockers.');

  return {
    urgency: tier,
    score,
    confidence,
    reason: buildReason(tier, signals, actions),
    summary,
    actions,
    decisions,
    mentions,
    questions,
    deadlines,
    signals,
    participants: stats.participants,
    counts: {
      messages: messages.length,
      actions: actions.length,
      decisions: decisions.length,
      mentions: mentions.length,
      questions: questions.length,
      openQuestions,
      deadlines: deadlines.length,
    },
  };
}

function formatSpan(minutes: number): string {
  if (minutes < 1) return 'under a minute';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
  const days = Math.floor(hours / 24);
  const remainingHours = hours % 24;
  return remainingHours === 0 ? `${days}d` : `${days}d ${remainingHours}h`;
}

/**
 * Convenience entry point: parses a raw transcript and triages it in one call.
 */
export function triageRawTranscript(
  raw: string,
  options: TriageOptions & ParseOptions = {}
): { messages: ParsedMessage[]; report: TriageReport } {
  const messages = parseConversation(raw, options);
  const report = triageConversation(messages, options);
  return { messages, report };
}

/**
 * Renders the report as a compact, human-readable plain-text brief.
 */
export function formatTriageReport(report: TriageReport): string {
  const lines: string[] = [];
  lines.push(`[${report.urgency}] score=${report.score} confidence=${Math.round(report.confidence * 100)}%`);
  lines.push(report.reason);
  lines.push('');
  for (const item of report.summary) lines.push(`- ${item}`);

  if (report.actions.length > 0) {
    lines.push('');
    lines.push('ACTION ITEMS');
    for (const action of report.actions) {
      const due = action.deadlineText ? ` (due: ${action.deadlineText})` : '';
      lines.push(`  [${action.priority}] ${action.task} — ${action.assignee}${due}`);
    }
  }
  if (report.decisions.length > 0) {
    lines.push('');
    lines.push('DECISIONS');
    for (const decision of report.decisions) lines.push(`  - ${decision.text}`);
  }
  if (report.mentions.length > 0) {
    lines.push('');
    lines.push('MENTIONS');
    for (const mention of report.mentions) lines.push(`  [${mention.urgency}] ${mention.author}: ${mention.message}`);
  }
  return lines.join('\n');
}
