/**
 * Optional LongMemory provider for the assistant. Nothing is loaded until a
 * caller explicitly creates it: `longmemory` stays an optional dependency and
 * the default local/own-model paths are untouched.
 */
export interface LongMemoryOptions {
  store?: 'sqlite';
  db_path?: string;
  tenant_id?: string;
  user_id?: string;
}

export interface MemoryEntry {
  user_id: string;
  text: string;
}

export interface MemoryQuery {
  text: string;
  mode?: 'strict';
}

/** The small surface this app uses; the rest of the LongMemory SDK is not assumed. */
export interface MemoryProvider {
  ingest(entry: MemoryEntry): Promise<unknown>;
  recall(query: MemoryQuery): Promise<unknown>;
  close(): Promise<void>;
}

/** In-memory unless `store`/`db_path` are given. Loads LongMemory lazily. */
export async function createLongMemoryProvider(options: LongMemoryOptions = {}): Promise<MemoryProvider> {
  const { createMemory } = await import('longmemory');
  const memory = await createMemory(options);
  return {
    ingest: entry => memory.ingest(entry),
    recall: query => memory.recall(query),
    close: () => memory.close(),
  };
}
