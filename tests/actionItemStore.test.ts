import { describe, it, expect } from 'vitest';
import {
  normalizeAssignee,
  createActionRecord,
  recordFromExtracted,
  addActions,
  canTransition,
  setActionStatus,
  toggleActionDone,
  updateAction,
  addActionNote,
  isOverdue,
  isDueToday,
  sortActions,
  inferDependencies,
  groupByAssignee,
  summarizeActions,
  findDuplicatePairs,
  serializeActionBoard,
} from '../src/lib/actionItemStore';
import type { ExtractedActionItem } from '../src/lib/heuristicTriage';

const NOW = new Date(2026, 11, 15, 10, 0, 0).getTime();

describe('actionItemStore — records & dedupe', () => {
  it('normalizes assignee labels', () => {
    expect(normalizeAssignee('@you')).toBe('You');
    expect(normalizeAssignee('me')).toBe('You');
    expect(normalizeAssignee('')).toBe('Unassigned');
    expect(normalizeAssignee('@sarah_dev')).toBe('Sarah Dev');
    expect(normalizeAssignee('alex')).toBe('Alex');
    expect(normalizeAssignee('Sarah Connor')).toBe('Sarah Connor');
  });

  it('creates records from extracted items with audit history', () => {
    const extracted: ExtractedActionItem = {
      id: 'action-1-0',
      task: 'Review PR #402 before 4 PM',
      assignee: 'You',
      priority: 'P1',
      deadlineText: '4:00 PM today',
      messageId: 'msg-1',
      messageIndex: 1,
      confidence: 0.9,
      keywords: ['review', 'pr', '402'],
    };
    const record = recordFromExtracted(extracted, NOW);
    expect(record.status).toBe('open');
    expect(record.completed).toBe(false);
    expect(record.task).toContain('Review PR #402');
    expect(record.tags).toContain('review');
    expect(record.history.length).toBe(1);
    expect(record.createdAt).toBe(NOW);
  });

  it('adds actions and merges near-duplicates, upgrading priority', () => {
    const first = addActions([], [{ task: 'Review the incident postmortem document', assignee: 'You', priority: 'P2' }], NOW);
    expect(first.added.length).toBe(1);
    expect(first.records.length).toBe(1);

    const second = addActions(
      first.records,
      [
        { task: 'Review the incident postmortem docs', assignee: 'You', priority: 'P0', deadlineText: 'EOD' },
        { task: 'Deploy billing hotfix to production', assignee: '@alex', priority: 'P0' },
      ],
      NOW + 1000
    );
    expect(second.records.length).toBe(2);
    expect(second.mergedCount).toBe(1);
    const merged = second.records[0]!;
    expect(merged.priority).toBe('P0');
    expect(merged.deadlineText).toBe('EOD');
    expect(merged.history.some((event) => event.type === 'merged')).toBe(true);
    expect(second.added[0]?.assignee).toBe('Alex');
  });
});

describe('actionItemStore — lifecycle', () => {
  const seeded = addActions(
    [],
    [
      { task: 'Review PR #402', assignee: 'You', priority: 'P1', dueAt: NOW - 3_600_000 },
      { task: 'Prepare rollback note', assignee: 'Alex', priority: 'P0', dueAt: NOW + 3_600_000 },
      { task: 'Update release checklist', assignee: 'Alex', priority: 'P2', dueAt: NOW + 60_000 },
    ],
    NOW
  ).records;

  it('validates transitions', () => {
    expect(canTransition('open', 'in_progress')).toBe(true);
    expect(canTransition('done', 'in_progress')).toBe(false);
    expect(canTransition('open', 'open')).toBe(false);
    expect(canTransition('blocked', 'done')).toBe(true);
  });

  it('transitions status and keeps audit trail', () => {
    const id = seeded[0]!.id;
    const inProgress = setActionStatus(seeded, id, 'in_progress', NOW + 500);
    expect(inProgress[0]?.status).toBe('in_progress');
    expect(inProgress[0]?.updatedAt).toBe(NOW + 500);

    const illegal = setActionStatus(inProgress, id, 'blocked', NOW + 600);
    expect(illegal[0]?.status).toBe('blocked');
    const done = setActionStatus(illegal, id, 'done', NOW + 700);
    expect(done[0]?.completed).toBe(true);
    expect(done[0]?.completedAt).toBe(NOW + 700);
    const reopen = toggleActionDone(done, id, NOW + 800);
    expect(reopen[0]?.status).toBe('open');
    expect(reopen[0]?.completedAt).toBeNull();
  });

  it('updates fields, records notes and ignores no-op patches', () => {
    const id = seeded[1]!.id;
    const updated = updateAction(seeded, id, { priority: 'P1', notes: 'initial' }, NOW + 50);
    expect(updated[1]?.priority).toBe('P1');
    expect(updated[1]?.history.length).toBe(2);

    const same = updateAction(updated, id, { priority: 'P1' }, NOW + 60);
    expect(same[1]?.history.length).toBe(2);

    const noted = addActionNote(updated, id, 'Blocked by staging credentials', NOW + 70);
    expect(noted[1]?.notes).toContain('Blocked by staging credentials');
    expect(addActionNote(noted, id, '   ', NOW + 80)[1]?.notes).toBe(noted[1]?.notes);
  });

  it('detects overdue and due-today items', () => {
    expect(isOverdue(seeded[0]!, NOW)).toBe(true);
    expect(isOverdue(seeded[1]!, NOW)).toBe(false);
    expect(isDueToday(seeded[1]!, NOW)).toBe(true);

    const done = setActionStatus(seeded, seeded[0]!.id, 'done', NOW);
    expect(isOverdue(done[0]!, NOW)).toBe(false);
  });

  it('sorts and groups by assignee', () => {
    const sorted = sortActions(seeded);
    expect(sorted.length).toBe(3);

    const groups = groupByAssignee(seeded, NOW);
    const alex = groups.find((group) => group.assignee === 'Alex');
    expect(alex?.total).toBe(2);
    expect(alex?.p0).toBe(1);
    expect(groups[0]?.assignee).toBe('Alex');

    const stats = summarizeActions(seeded, NOW);
    expect(stats.total).toBe(3);
    expect(stats.open).toBe(3);
    expect(stats.overdue).toBe(1);
    expect(stats.byPriority.P0).toBe(1);
    expect(stats.completionRate).toBe(0);

    const afterDone = summarizeActions(setActionStatus(seeded, seeded[0]!.id, 'done', NOW), NOW);
    expect(afterDone.done).toBe(1);
    expect(afterDone.completionRate).toBeCloseTo(0.333, 2);
  });

  it('infers dependencies from phrasing and finds duplicate pairs', () => {
    const withDeps = addActions(
      [],
      [
        { task: 'Apply the database migration to staging', assignee: 'Alex' },
        { task: 'Deploy the API after the database migration is applied', assignee: 'You' },
      ],
      NOW
    ).records;
    const linked = inferDependencies(withDeps);
    const dependent = linked.find((record) => record.task.includes('after'));
    expect(dependent?.dependsOn.length).toBeGreaterThanOrEqual(1);

    const dup = addActions([], [{ task: 'Review the quarterly budget spreadsheet today', assignee: 'You' }], NOW).records;
    const dup2 = addActions(dup, [{ task: 'Review quarterly budget spreadsheet', assignee: 'Alex' }], NOW).records;
    expect(findDuplicatePairs(dup2).length).toBe(1);
  });

  it('serializes the action board', () => {
    const json = serializeActionBoard(seeded);
    const parsed = JSON.parse(json) as { version: number; records: unknown[] };
    expect(parsed.version).toBe(1);
    expect(parsed.records.length).toBe(3);
    expect(createActionRecord({ task: 'x' }, NOW).id).toContain('act-');
  });
});
