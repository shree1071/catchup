/**
 * localStore.ts — Versioned, quota-safe persistence for CatchUp.
 *
 * A tiny wrapper over Web Storage (localStorage) with:
 *  - Namespaced keys so several boards can coexist
 *  - Envelope format { version, updatedAt, expiresAt, data }
 *  - Forward migrations between schema versions
 *  - TTL support and graceful fallback to an in-memory adapter (SSR / private mode)
 *  - Snapshot export/import for backups
 */

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface StoreEnvelope<T = unknown> {
  version: number;
  updatedAt: number;
  expiresAt: number | null;
  data: T;
}

export interface Migration {
  from: number;
  to: number;
  migrate(data: unknown): unknown;
  description?: string;
}

export interface LocalStoreOptions {
  namespace?: string;
  version?: number;
  migrations?: Migration[];
  /** Default TTL in milliseconds. `null` disables expiration. */
  ttlMs?: number | null;
  adapter?: StorageAdapter;
  now?: () => number;
  onError?: (error: unknown, operation: 'get' | 'set' | 'remove' | 'migrate') => void;
}

export interface LocalStore<T> {
  readonly namespace: string;
  readonly version: number;
  get(key: string): T | null;
  getWithDefault<D>(key: string, fallback: D): T | D;
  set(key: string, value: T, ttlOverrideMs?: number | null): boolean;
  remove(key: string): boolean;
  has(key: string): boolean;
  keys(): string[];
  clear(): boolean;
  inspect(key: string): StoreEnvelope<T> | null;
  count(): number;
}

export interface SnapshotFile {
  format: 'catchup-snapshot';
  formatVersion: number;
  namespace: string;
  exportedAt: number;
  entries: Record<string, StoreEnvelope<unknown>>;
}

export interface ApplyMigrationsResult {
  ok: boolean;
  data: unknown;
  fromVersion: number;
  toVersion: number;
  applied: number[];
  error?: string;
}

const INDEX_KEY = '__index__';
const SNAPSHOT_FORMAT_VERSION = 1;

/**
 * Creates an in-memory storage adapter. Useful for tests, SSR and as a safe
 * fallback when localStorage is blocked (Safari private mode, disabled cookies).
 */
export function createMemoryAdapter(initial: Record<string, string> = {}): StorageAdapter & { dump(): Record<string, string> } {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
    removeItem(key: string): void {
      map.delete(key);
    },
    dump(): Record<string, string> {
      const result: Record<string, string> = {};
      for (const [key, value] of map.entries()) result[key] = value;
      return result;
    },
  };
}

function isAdapterUsable(adapter: StorageAdapter): boolean {
  try {
    const probe = '__catchup_probe__';
    adapter.setItem(probe, '1');
    const value = adapter.getItem(probe);
    adapter.removeItem(probe);
    return value === '1';
  } catch {
    return false;
  }
}

let fallbackAdapter: StorageAdapter | null = null;

/**
 * Returns window.localStorage when it is actually writable, otherwise a shared
 * in-memory adapter. Safe to call during SSR (returns memory adapter).
 */
export function getDefaultAdapter(): StorageAdapter {
  try {
    const candidate = (globalThis as { localStorage?: StorageAdapter }).localStorage;
    if (candidate && isAdapterUsable(candidate)) return candidate;
  } catch {
    // Accessing localStorage can throw SecurityError in sandboxed iframes.
  }
  if (!fallbackAdapter) fallbackAdapter = createMemoryAdapter();
  return fallbackAdapter;
}

function isEnvelope(value: unknown): value is StoreEnvelope<unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.version === 'number' && typeof record.updatedAt === 'number' && 'data' in record;
}

/**
 * Applies sequential migrations from `fromVersion` up to `targetVersion`.
 * Fails cleanly (ok=false) when a required step is missing or a migration
 * throws, so corrupted state is discarded instead of crashing the app.
 */
export function runMigrations(
  data: unknown,
  fromVersion: number,
  targetVersion: number,
  migrations: Migration[]
): ApplyMigrationsResult {
  const applied: number[] = [];
  let current = data;
  let version = fromVersion;

  if (version > targetVersion) {
    return { ok: false, data: null, fromVersion, toVersion: targetVersion, applied, error: `Stored version ${version} is newer than supported ${targetVersion}` };
  }

  let guard = 0;
  while (version < targetVersion && guard < 50) {
    guard += 1;
    const step = migrations.find((migration) => migration.from === version && migration.to > version);
    if (!step) {
      return { ok: false, data: null, fromVersion, toVersion: targetVersion, applied, error: `No migration path from version ${version}` };
    }
    try {
      current = step.migrate(current);
    } catch (error) {
      return {
        ok: false,
        data: null,
        fromVersion,
        toVersion: targetVersion,
        applied,
        error: error instanceof Error ? error.message : 'Migration threw',
      };
    }
    applied.push(step.to);
    version = step.to;
  }

  if (version !== targetVersion) {
    return { ok: false, data: null, fromVersion, toVersion: targetVersion, applied, error: 'Migration chain did not reach target version' };
  }
  return { ok: true, data: current, fromVersion, toVersion: targetVersion, applied };
}

/**
 * Creates a namespaced, versioned store. Never throws: storage failures are
 * reported via `onError` and surfaced as null/false return values.
 */
export function createLocalStore<T = unknown>(options: LocalStoreOptions = {}): LocalStore<T> {
  const namespace = (options.namespace ?? 'catchup').replace(/[^a-zA-Z0-9._-]/g, '-');
  const version = options.version ?? 1;
  const migrations = options.migrations ?? [];
  const defaultTtl = options.ttlMs ?? null;
  const now = options.now ?? (() => Date.now());
  const onError = options.onError ?? (() => undefined);
  const adapter = options.adapter ?? getDefaultAdapter();

  const prefix = `${namespace}:`;
  const fullKey = (key: string) => `${prefix}${key}`;

  const readIndex = (): string[] => {
    try {
      const raw = adapter.getItem(fullKey(INDEX_KEY));
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0);
    } catch (error) {
      onError(error, 'get');
      return [];
    }
  };

  const writeIndex = (keys: string[]): void => {
    try {
      adapter.setItem(fullKey(INDEX_KEY), JSON.stringify([...new Set(keys)].sort()));
    } catch (error) {
      onError(error, 'set');
    }
  };

  const safeGet = (key: string): string | null => {
    try {
      return adapter.getItem(fullKey(key));
    } catch (error) {
      onError(error, 'get');
      return null;
    }
  };

  const safeRemove = (key: string): boolean => {
    try {
      adapter.removeItem(fullKey(key));
      return true;
    } catch (error) {
      onError(error, 'remove');
      return false;
    }
  };

  const store: LocalStore<T> = {
    namespace,
    version,

    get(key: string): T | null {
      const envelope = store.inspect(key);
      return envelope ? envelope.data : null;
    },

    getWithDefault<D>(key: string, fallback: D): T | D {
      const value = store.get(key);
      return value === null ? fallback : value;
    },

    inspect(key: string): StoreEnvelope<T> | null {
      if (!key) return null;
      const raw = safeGet(key);
      if (raw === null) return null;

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch (error) {
        onError(error, 'get');
        safeRemove(key);
        return null;
      }

      // Backwards compatibility: a bare (non-envelope) value is treated as v0.
      const envelope: StoreEnvelope<unknown> = isEnvelope(parsed)
        ? parsed
        : { version: 0, updatedAt: now(), expiresAt: null, data: parsed };

      if (envelope.expiresAt !== null && now() >= envelope.expiresAt) {
        safeRemove(key);
        const remaining = readIndex().filter((entry) => entry !== key);
        writeIndex(remaining);
        return null;
      }

      if (envelope.version !== version) {
        if (envelope.version > version) {
          onError(new Error(`Stored version ${envelope.version} exceeds supported ${version}`), 'migrate');
          return null;
        }
        const migrated = runMigrations(envelope.data, envelope.version, version, migrations);
        if (!migrated.ok) {
          onError(new Error(migrated.error ?? 'Migration failed'), 'migrate');
          return null;
        }
        const upgraded: StoreEnvelope<T> = {
          version,
          updatedAt: now(),
          expiresAt: envelope.expiresAt ?? null,
          data: migrated.data as T,
        };
        try {
          adapter.setItem(fullKey(key), JSON.stringify(upgraded));
        } catch (error) {
          onError(error, 'set');
        }
        return upgraded;
      }

      return { ...envelope, version: envelope.version, updatedAt: envelope.updatedAt, expiresAt: envelope.expiresAt ?? null, data: envelope.data as T };
    },

    set(key: string, value: T, ttlOverrideMs?: number | null): boolean {
      if (!key) return false;
      const ttl = ttlOverrideMs === undefined ? defaultTtl : ttlOverrideMs;
      const timestamp = now();
      const envelope: StoreEnvelope<T> = {
        version,
        updatedAt: timestamp,
        expiresAt: typeof ttl === 'number' && ttl > 0 ? timestamp + ttl : null,
        data: value,
      };

      try {
        const serialized = JSON.stringify(envelope);
        adapter.setItem(fullKey(key), serialized);
      } catch (error) {
        onError(error, 'set');
        return false;
      }

      const index = readIndex();
      if (!index.includes(key)) writeIndex([...index, key]);
      return true;
    },

    remove(key: string): boolean {
      if (!key) return false;
      const removed = safeRemove(key);
      const remaining = readIndex().filter((entry) => entry !== key);
      writeIndex(remaining);
      return removed;
    },

    has(key: string): boolean {
      if (!key) return false;
      return store.inspect(key) !== null;
    },

    keys(): string[] {
      return readIndex();
    },

    clear(): boolean {
      const index = readIndex();
      let ok = true;
      for (const key of index) {
        if (!safeRemove(key)) ok = false;
      }
      if (!safeRemove(INDEX_KEY)) ok = false;
      return ok;
    },

    count(): number {
      return readIndex().length;
    },
  };

  return store;
}

/**
 * Exports every live entry in a store as a portable snapshot document.
 */
export function exportStoreSnapshot<T>(store: LocalStore<T>, now: number = Date.now()): string {
  const entries: Record<string, StoreEnvelope<unknown>> = {};
  for (const key of store.keys()) {
    const envelope = store.inspect(key);
    if (envelope) {
      entries[key] = {
        version: envelope.version,
        updatedAt: envelope.updatedAt,
        expiresAt: envelope.expiresAt,
        data: envelope.data,
      };
    }
  }
  const snapshot: SnapshotFile = {
    format: 'catchup-snapshot',
    formatVersion: SNAPSHOT_FORMAT_VERSION,
    namespace: store.namespace,
    exportedAt: now,
    entries,
  };
  return JSON.stringify(snapshot, null, 2);
}

/**
 * Imports a snapshot produced by `exportStoreSnapshot`. Returns the number of
 * entries restored, or -1 when the snapshot is invalid.
 */
export function importStoreSnapshot<T>(store: LocalStore<T>, snapshotJson: string): number {
  let parsed: unknown;
  try {
    parsed = JSON.parse(snapshotJson);
  } catch {
    return -1;
  }
  if (typeof parsed !== 'object' || parsed === null) return -1;
  const candidate = parsed as Partial<SnapshotFile>;
  if (candidate.format !== 'catchup-snapshot' || typeof candidate.entries !== 'object' || candidate.entries === null) {
    return -1;
  }

  let restored = 0;
  for (const [key, envelope] of Object.entries(candidate.entries)) {
    if (!isEnvelope(envelope)) continue;
    const ok = store.set(key, envelope.data as T, null);
    if (ok) restored += 1;
  }
  return restored;
}

/**
 * Estimates the serialized UTF-8 byte size of a value (useful for quota UX).
 */
export function estimateStorageBytes(value: unknown): number {
  try {
    const serialized = JSON.stringify(value);
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(serialized).length;
    return serialized.length * 2;
  } catch {
    return 0;
  }
}
