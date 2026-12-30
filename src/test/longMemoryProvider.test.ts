import { describe, expect, it } from 'vitest';
import { createLongMemoryProvider } from '@/services/assistant/longMemoryProvider';

describe('optional LongMemory provider', () => {
  it('ingests and recalls through the installed longmemory package', async () => {
    const provider = await createLongMemoryProvider();
    try {
      await provider.ingest({ user_id: 'alice', text: 'I prefer TypeScript' });
      const result = await provider.recall({ text: 'What language?', mode: 'strict' });
      expect(JSON.stringify(result)).toContain('TypeScript');
    } finally {
      await provider.close();
    }
  });
});
