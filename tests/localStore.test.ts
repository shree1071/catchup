import { describe, it, expect } from 'vitest';
import {
  createMemoryAdapter,
  getDefaultAdapter,
  runMigrations,
  createLocalStore,
  exportStoreSnapshot,
  importStoreSnapshot,
  estimateStorageBytes,
  type Migration,
} from '../src/lib/localStore';

describe('localStore — migrations', () => {
  const migrations: Migration[] = [
    { from: 1, to: 2, migrate: (data) => ({ ...(data as Record<string, unknown>), upgradedV2: true }) },
    { from: 2, to: 3, migrate: (data) => ({ ...(data as Record<string, unknown>), items: ((data as { items?: unknown[] }).items ?? []).concat('migrated') }) },
  ];

  it('applies migration chains sequentially', () => {
    const result = runMigrations({ items: ['a'] }, 1, 3, migrations);
    expect(result.ok).toBe(true);
    expect(result.applied).toEqual([2, 3]);
    expect(result.data).toEqual({ items: ['a', 'migrated'], upgradedV2: true });
  });

  it('reports missing paths, newer versions and thrown errors', () => {
    const missing = runMigrations({}, 1, 4, migrations);
    expect(missing.ok).toBe(false);
    expect(missing.error).toContain('No migration path');

    const newer = runMigrations({}, 5, 3, migrations);
    expect(newer.ok).toBe(false);
    expect(newer.error).toContain('newer');

    const throwing: Migration[] = [{ from: 1, to: 2, migrate: () => { throw new Error('boom'); } }];
    const failed = runMigrations({}, 1, 2, throwing);
    expect(failed.ok).toBe(false);
    expect(failed.error).toBe('boom');

    expect(runMigrations({ a: 1 }, 2, 2, []).ok).toBe(true);
  });
});

describe('localStore — core operations', () => {
  it('sets, gets, lists, removes and clears namespaced entries', () => {
    const adapter = createMemoryAdapter();
    const store = createLocalStore<{ count: number }>({ namespace: 'board-a', adapter });

    expect(store.set('daily', { count: 3 })).toBe(true);
    expect(store.get('daily')).toEqual({ count: 3 });
    expect(store.has('daily')).toBe(true);
    expect(store.keys()).toEqual(['daily']);
    expect(store.count()).toBe(1);
    expect(store.getWithDefault('missing', { count: 1 })).toEqual({ count: 1 });

    const other = createLocalStore<{ count: number }>({ namespace: 'board-b', adapter });
    expect(other.get('daily')).toBeNull();
    other.set('daily', { count: 99 });
    expect(store.get('daily')).toEqual({ count: 3 });

    expect(store.remove('daily')).toBe(true);
    expect(store.get('daily')).toBeNull();
    expect(store.has('daily')).toBe(false);
    expect(store.set('', { count: 1 })).toBe(false);

    store.set('a', { count: 1 });
    store.set('b', { count: 2 });
    expect(store.clear()).toBe(true);
    expect(store.keys()).toEqual([]);
    expect(other.get('daily')).toEqual({ count: 99 });
  });

  it('expires entries according to TTL', () => {
    let clock = 1_000_000;
    const adapter = createMemoryAdapter();
    const store = createLocalStore<string>({ adapter, now: () => clock, ttlMs: 5_000 });

    store.set('ephemeral', 'value');
    expect(store.get('ephemeral')).toBe('value');
    clock += 4_999;
    expect(store.get('ephemeral')).toBe('value');
    clock += 1;
    expect(store.get('ephemeral')).toBeNull();
    expect(store.keys()).toEqual([]);

    store.set('long', 'value', null);
    clock += 60_000;
    expect(store.get('long')).toBe('value');
  });

  it('migrates stored envelopes lazily on read', () => {
    const adapter = createMemoryAdapter();
    const v1 = createLocalStore<{ list: string[] }>({ namespace: 'mig', adapter, version: 1 });
    v1.set('notes', { list: ['one'] });

    const v2 = createLocalStore<{ list: string[]; v2: boolean }>({
      namespace: 'mig',
      adapter,
      version: 2,
      migrations: [
        {
          from: 1,
          to: 2,
          migrate: (data) => ({ ...(data as { list: string[] }), v2: true }),
        },
      ],
    });

    const migrated = v2.get('notes');
    expect(migrated).toEqual({ list: ['one'], v2: true });
    const envelope = v2.inspect('notes');
    expect(envelope?.version).toBe(2);
  });

  it('handles legacy bare values and corrupt JSON', () => {
    const adapter = createMemoryAdapter();
    const store = createLocalStore<{ ok: boolean }>({
      namespace: 'legacy',
      adapter,
      version: 0,
    });
    adapter.setItem('legacy:bare', JSON.stringify({ ok: true }));
    expect(store.get('bare')).toEqual({ ok: true });
    expect(store.inspect('bare')?.version).toBe(0);

    adapter.setItem('legacy:broken', '{not json');
    expect(store.get('broken')).toBeNull();
    expect(store.has('broken')).toBe(false);
  });

  it('survives storage quota errors and reports them', () => {
    const errors: string[] = [];
    const adapter = createMemoryAdapter();
    const originalSet = adapter.setItem.bind(adapter);
    adapter.setItem = (key: string, value: string) => {
      if (key.endsWith('huge')) throw new Error('QuotaExceededError');
      originalSet(key, value);
    };
    const store = createLocalStore<{ blob: string }>({
      namespace: 'quota',
      adapter,
      onError: (error, operation) => errors.push(`${operation}:${error instanceof Error ? error.message : String(error)}`),
    });

    expect(store.set('huge', { blob: 'x'.repeat(10) })).toBe(false);
    expect(errors.some((entry) => entry.includes('QuotaExceededError'))).toBe(true);
    expect(store.set('small', { blob: 'ok' })).toBe(true);
    expect(store.get('small')).toEqual({ blob: 'ok' });
  });

  it('exports and imports snapshots', () => {
    const source = createLocalStore<{ n: number }>({ namespace: 'src', adapter: createMemoryAdapter() });
    source.set('one', { n: 1 });
    source.set('two', { n: 2 });
    const snapshot = exportStoreSnapshot(source, 123456);

    const parsed = JSON.parse(snapshot) as { format: string; formatVersion: number; namespace: string; entries: Record<string, unknown> };
    expect(parsed.format).toBe('catchup-snapshot');
    expect(parsed.formatVersion).toBe(1);
    expect(parsed.namespace).toBe('src');
    expect(Object.keys(parsed.entries).sort()).toEqual(['one', 'two']);

    const target = createLocalStore<{ n: number }>({ namespace: 'dst', adapter: createMemoryAdapter() });
    expect(importStoreSnapshot(target, snapshot)).toBe(2);
    expect(target.get('one')).toEqual({ n: 1 });
    expect(target.get('two')).toEqual({ n: 2 });

    expect(importStoreSnapshot(target, 'not json')).toBe(-1);
    expect(importStoreSnapshot(target, JSON.stringify({ format: 'other' }))).toBe(-1);
  });

  it('provides a default adapter, byte estimation and helper exports', () => {
    const adapter = getDefaultAdapter();
    adapter.setItem('probe-key', '1');
    expect(adapter.getItem('probe-key')).toBe('1');
    adapter.removeItem('probe-key');

    expect(estimateStorageBytes({ a: 1 })).toBeGreaterThan(0);
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(estimateStorageBytes(circular)).toBe(0);
    expect(createMemoryAdapter({ a: '1' }).dump()).toEqual({ a: '1' });
  });
});
