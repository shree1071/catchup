/**
 * actionItemStore.ts — Immutable lifecycle management for extracted action items.
 *
 * Bridges the stateless triage output with a persistent, auditable checklist:
 * deduplicates incoming items, tracks status transitions, computes overdue
 * counts and groups work per assignee.
 */

import { jaccardSimilarity, type ExtractedActionItem } from './heuristicTriage';

export type ActionStatus = 'open' | 'in_progress' | 'blocked' | 'done' | 'dropped';

export type ActionPriority = 'P0' | 'P1' | 'P2';

export interface ActionEvent {
  at: number;
  type: 'created' | 'status' | 'edited' | 'note' | 'merged';
  detail: string;
}

export interface ActionRecord {
  id: string;
  task: string;
  assignee: string;
  priority: ActionPriority;
  deadlineText: string | null;
  dueAt: number | null;
  status: ActionStatus;
  completed: boolean;
  sourceMessageId: string | null;
  sourceMessageIndex: number | null;
  confidence: number;
  tags: string[];
  notes: string;
  dependsOn: string[];
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
  history: ActionEvent[];
}

export interface ActionInput {
  id?: string;
  task: string;
  assignee?: string;
  priority?: ActionPriority;
  deadlineText?: string | null;
  dueAt?: number | null;
  sourceMessageId?: string | null;
  sourceMessageIndex?: number | null;
  confidence?: number;
  tags?: string[];
}

export interface AddActionsResult {
  records: ActionRecord[];
  added: ActionRecord[];
  mergedCount: number;
  duplicatesSkipped: number;
}

export interface AssigneeGroup {
  assignee: string;
  total: number;
  open: number;
  inProgress: number;
  blocked: number;
  done: number;
  p0: number;
  overdue: number;
  items: ActionRecord[];
}

export interface ActionStats {
  total: number;
  open: number;
  inProgress: number;
  blocked: number;
  done: number;
  dropped: number;
  overdue: number;
  dueToday: number;
  completionRate: number;
  activeCount: number;
  byPriority: Record<ActionPriority, number>;
}

const TRANSITIONS: Record<ActionStatus, ActionStatus[]> = {
  open: ['in_progress', 'blocked', 'done', 'dropped'],
  in_progress: ['open', 'blocked', 'done', 'dropped'],
  blocked: ['in_progress', 'dropped', 'done'],
  done: ['open', 'dropped'],
  dropped: ['open'],
};

const PRIORITY_ORDER: Record<ActionPriority, number> = { P0: 0, P1: 1, P2: 2 };
const STATUS_ORDER: Record<ActionStatus, number> = { blocked: 0, in_progress: 1, open: 2, done: 3, dropped: 4 };

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Normalizes assignee labels so "@you", "me", "self" and empty values collapse
 * into consistent display names.
 */
export function normalizeAssignee(input: string | null | undefined): string {
  const raw = (input ?? '').trim();
  if (!raw) return 'Unassigned';
  const lower = raw.toLowerCase().replace(/^@/, '');
  if (lower === 'you' || lower === 'me' || lower === 'self') return 'You';
  if (lower === 'unassigned' || lower === 'team' || lower === 'anyone') return 'Unassigned';
  if (raw.startsWith('@') || /^[a-z0-9._-]+$/.test(raw)) {
    const clean = raw.replace(/^@/, '').replace(/[._]/g, ' ');
    return clean
      .split(' ')
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/**
 * Creates a new OPEN record with a creation event in its audit history.
 */
export function createActionRecord(input: ActionInput, now: number = Date.now()): ActionRecord {
  const assignee = normalizeAssignee(input.assignee);
  const task = input.task.trim();
  const slug = task
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return {
    id: input.id ?? `act-${now}-${slug || 'item'}`,
    task,
    assignee,
    priority: input.priority ?? 'P2',
    deadlineText: input.deadlineText ?? null,
    dueAt: input.dueAt ?? null,
    status: 'open',
    completed: false,
    sourceMessageId: input.sourceMessageId ?? null,
    sourceMessageIndex: input.sourceMessageIndex ?? null,
    confidence: input.confidence ?? 0.6,
    tags: [...(input.tags ?? [])],
    notes: '',
    dependsOn: [],
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    history: [{ at: now, type: 'created', detail: `Created as ${input.priority ?? 'P2'} for ${assignee}` }],
  };
}

/**
 * Converts an engine-extracted action item into a store record.
 */
export function recordFromExtracted(item: ExtractedActionItem, now: number = Date.now()): ActionRecord {
  return createActionRecord(
    {
      id: item.id,
      task: item.task,
      assignee: item.assignee,
      priority: item.priority,
      deadlineText: item.deadlineText,
      sourceMessageId: item.messageId,
      sourceMessageIndex: item.messageIndex,
      confidence: item.confidence,
      tags: item.keywords.slice(0, 4),
    },
    now
  );
}

function findDuplicate(records: ActionRecord[], candidate: ActionRecord): ActionRecord | null {
  for (const record of records) {
    if (record.status === 'dropped') continue;
    const similarTask = jaccardSimilarity(record.task, candidate.task) >= 0.6;
    if (!similarTask) continue;
    const sameOwner = record.assignee === candidate.assignee || record.assignee === 'Unassigned' || candidate.assignee === 'Unassigned';
    if (sameOwner) return record;
  }
  return null;
}

/**
 * Adds incoming actions to the store, merging near-duplicates instead of
 * creating noise. A merged duplicate can upgrade the priority and fill in a
 * missing deadline/owner.
 */
export function addActions(
  existing: ActionRecord[],
  incoming: ActionInput[],
  now: number = Date.now()
): AddActionsResult {
  const records = [...existing];
  const added: ActionRecord[] = [];
  let mergedCount = 0;
  let duplicatesSkipped = 0;

  for (const input of incoming) {
    if (!input.task.trim()) continue;
    const candidate = createActionRecord(input, now);
    const duplicate = findDuplicate(records, candidate);

    if (duplicate) {
      const index = records.indexOf(duplicate);
      const merged: ActionRecord = {
        ...duplicate,
        priority: PRIORITY_ORDER[candidate.priority] < PRIORITY_ORDER[duplicate.priority] ? candidate.priority : duplicate.priority,
        deadlineText: duplicate.deadlineText ?? candidate.deadlineText,
        dueAt: duplicate.dueAt ?? candidate.dueAt,
        assignee: duplicate.assignee === 'Unassigned' ? candidate.assignee : duplicate.assignee,
        confidence: Math.max(duplicate.confidence, candidate.confidence),
        tags: [...new Set([...duplicate.tags, ...candidate.tags])],
        updatedAt: now,
        history: [...duplicate.history, { at: now, type: 'merged', detail: `Merged duplicate from ${candidate.sourceMessageId ?? 'unknown source'}` }],
      };
      const unchanged =
        merged.priority === duplicate.priority &&
        merged.deadlineText === duplicate.deadlineText &&
        merged.assignee === duplicate.assignee &&
        merged.tags.length === duplicate.tags.length;
      if (unchanged) duplicatesSkipped += 1;
      else mergedCount += 1;
      records[index] = merged;
      continue;
    }

    records.push(candidate);
    added.push(candidate);
  }

  return { records, added, mergedCount, duplicatesSkipped };
}

/**
 * Moves an action to a new status if the transition is legal. Returns the same
 * array when the id is unknown or the transition is rejected, plus a reason in
 * that case via the `ok` helper below.
 */
export function canTransition(from: ActionStatus, to: ActionStatus): boolean {
  if (from === to) return false;
  return TRANSITIONS[from].includes(to);
}

export function setActionStatus(
  records: ActionRecord[],
  id: string,
  status: ActionStatus,
  now: number = Date.now(),
  detail?: string
): ActionRecord[] {
  return records.map((record) => {
    if (record.id !== id) return record;
    if (!canTransition(record.status, status)) return record;
    return {
      ...record,
      status,
      completed: status === 'done',
      completedAt: status === 'done' ? now : null,
      updatedAt: now,
      history: [
        ...record.history,
        { at: now, type: 'status', detail: detail ?? `${record.status} → ${status}` },
      ],
    };
  });
}

/**
 * Bulk convenience: toggles an open action to done and vice versa.
 */
export function toggleActionDone(records: ActionRecord[], id: string, now: number = Date.now()): ActionRecord[] {
  const target = records.find((record) => record.id === id);
  if (!target) return records;
  if (target.status === 'done') return setActionStatus(records, id, 'open', now, 'Reopened');
  return setActionStatus(records, id, 'done', now, 'Marked complete');
}

/**
 * Applies editable field patches (task text, priority, owner, deadline, tags, notes).
 */
export function updateAction(
  records: ActionRecord[],
  id: string,
  patch: Partial<Pick<ActionRecord, 'task' | 'assignee' | 'priority' | 'deadlineText' | 'dueAt' | 'tags' | 'notes' | 'dependsOn'>>,
  now: number = Date.now()
): ActionRecord[] {
  return records.map((record) => {
    if (record.id !== id) return record;
    const next: ActionRecord = {
      ...record,
      ...patch,
      assignee: patch.assignee !== undefined ? normalizeAssignee(patch.assignee) : record.assignee,
      task: patch.task !== undefined ? patch.task.trim() || record.task : record.task,
      tags: patch.tags ? [...new Set(patch.tags)] : record.tags,
      dependsOn: patch.dependsOn ? [...new Set(patch.dependsOn)] : record.dependsOn,
      updatedAt: now,
    };
    const changedFields = Object.keys(patch).filter((key) => {
      const k = key as keyof typeof patch;
      return JSON.stringify(patch[k]) !== JSON.stringify(record[k as keyof ActionRecord]);
    });
    if (changedFields.length === 0) return record;
    next.history = [
      ...record.history,
      { at: now, type: 'edited', detail: `Updated ${changedFields.join(', ')}` },
    ];
    return next;
  });
}

export function addActionNote(records: ActionRecord[], id: string, note: string, now: number = Date.now()): ActionRecord[] {
  const trimmed = note.trim();
  if (!trimmed) return records;
  return records.map((record) => {
    if (record.id !== id) return record;
    return {
      ...record,
      notes: record.notes ? `${record.notes}\n${trimmed}` : trimmed,
      updatedAt: now,
      history: [...record.history, { at: now, type: 'note', detail: trimmed.slice(0, 80) }],
    };
  });
}

export function isOverdue(record: ActionRecord, now: number = Date.now()): boolean {
  if (record.status === 'done' || record.status === 'dropped') return false;
  return record.dueAt !== null && record.dueAt < now;
}

export function isDueToday(record: ActionRecord, now: number = Date.now()): boolean {
  if (record.status === 'done' || record.status === 'dropped' || record.dueAt === null) return false;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = start.getTime() + 86_400_000;
  return record.dueAt >= start.getTime() && record.dueAt < end;
}

/**
 * Deterministic ordering: blocked first, then in-progress, then open, then
 * priority, then due date, then creation time.
 */
export function sortActions(records: ActionRecord[]): ActionRecord[] {
  return [...records].sort((a, b) => {
    const statusDelta = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (statusDelta !== 0) return statusDelta;
    const priorityDelta = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
    if (priorityDelta !== 0) return priorityDelta;
    const dueA = a.dueAt ?? Number.MAX_SAFE_INTEGER;
    const dueB = b.dueAt ?? Number.MAX_SAFE_INTEGER;
    if (dueA !== dueB) return dueA - dueB;
    return a.createdAt - b.createdAt || a.id.localeCompare(b.id);
  });
}

/**
 * Finds dependency edges from phrasing such as "after the migration", "once
 * <task keywords> lands", or explicit "depends on".
 */
export function inferDependencies(records: ActionRecord[]): ActionRecord[] {
  return records.map((record) => {
    if (record.dependsOn.length > 0) return record;
    const lowerTask = record.task.toLowerCase();
    if (!/\b(after|once|depends on|blocked by|waiting on|following)\b/.test(lowerTask)) return record;

    const dependencies: string[] = [];
    for (const other of records) {
      if (other.id === record.id) continue;
      const similarity = jaccardSimilarity(record.task, other.task);
      if (similarity >= 0.18) dependencies.push(other.id);
    }
    if (dependencies.length === 0) return record;
    return { ...record, dependsOn: dependencies.slice(0, 3) };
  });
}

export function groupByAssignee(records: ActionRecord[], now: number = Date.now()): AssigneeGroup[] {
  const map = new Map<string, ActionRecord[]>();
  for (const record of records) {
    const bucket = map.get(record.assignee) ?? [];
    bucket.push(record);
    map.set(record.assignee, bucket);
  }

  return [...map.entries()]
    .map(([assignee, items]) => {
      const active = items.filter((item) => item.status !== 'dropped');
      return {
        assignee,
        total: active.length,
        open: active.filter((item) => item.status === 'open').length,
        inProgress: active.filter((item) => item.status === 'in_progress').length,
        blocked: active.filter((item) => item.status === 'blocked').length,
        done: active.filter((item) => item.status === 'done').length,
        p0: active.filter((item) => item.priority === 'P0').length,
        overdue: active.filter((item) => isOverdue(item, now)).length,
        items: sortActions(active),
      };
    })
    .sort((a, b) => b.p0 - a.p0 || b.overdue - a.overdue || b.open - a.open || a.assignee.localeCompare(b.assignee));
}

export function summarizeActions(records: ActionRecord[], now: number = Date.now()): ActionStats {
  const active = records.filter((record) => record.status !== 'dropped');
  const done = active.filter((record) => record.status === 'done').length;
  const byPriority: Record<ActionPriority, number> = { P0: 0, P1: 0, P2: 0 };
  for (const record of active) {
    if (record.status !== 'done') byPriority[record.priority] += 1;
  }
  return {
    total: records.length,
    open: active.filter((record) => record.status === 'open').length,
    inProgress: active.filter((record) => record.status === 'in_progress').length,
    blocked: active.filter((record) => record.status === 'blocked').length,
    done,
    dropped: records.filter((record) => record.status === 'dropped').length,
    overdue: active.filter((record) => isOverdue(record, now)).length,
    dueToday: active.filter((record) => isDueToday(record, now)).length,
    completionRate: active.length > 0 ? round(done / active.length, 3) : 0,
    activeCount: active.length - done,
    byPriority,
  };
}

/**
 * Returns pairs of suspected duplicate records that are not yet merged.
 */
export function findDuplicatePairs(records: ActionRecord[], threshold = 0.65): Array<{ a: ActionRecord; b: ActionRecord; similarity: number }> {
  const pairs: Array<{ a: ActionRecord; b: ActionRecord; similarity: number }> = [];
  for (let i = 0; i < records.length; i += 1) {
    const a = records[i];
    if (!a || a.status === 'dropped') continue;
    for (let j = i + 1; j < records.length; j += 1) {
      const b = records[j];
      if (!b || b.status === 'dropped') continue;
      const similarity = round(jaccardSimilarity(a.task, b.task), 3);
      if (similarity >= threshold) pairs.push({ a, b, similarity });
    }
  }
  return pairs.sort((x, y) => y.similarity - x.similarity);
}

/**
 * Exports a clean JSON-serializable snapshot of the action board.
 */
export function serializeActionBoard(records: ActionRecord[]): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: Date.now(),
      records: records.map((record) => ({
        ...record,
        history: record.history.slice(-10),
      })),
    },
    null,
    2
  );
}
