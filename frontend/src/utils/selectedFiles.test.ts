import { describe, expect, it } from 'vitest';
import { readSelectedFile, snapshotSelection } from './selectedFiles';

describe('selected file snapshots', () => {
  it('copies name, type and bytes into memory, including Unicode names', async () => {
    const original = new File(['notes ✓'], 'Notes – जावा 1.pdf', { type: '' });
    const copy = await readSelectedFile(original);
    expect(copy).not.toBe(original);
    expect(copy.name).toBe('Notes – जावा 1.pdf');
    expect(copy.type).toBe('');
    expect(await copy.text()).toBe('notes ✓');
  });

  it('reports empty files and leaves files above the read limit unread', async () => {
    const big = new File(['x'.repeat(50)], 'big.zip');
    const result = await snapshotSelection([new File([], 'empty.txt'), big], () => 10);
    expect(result[0].error).toBe('empty.txt is empty.');
    expect(result[1].file).toBe(big);
  });

  it('turns an unreadable provider file into an actionable message', async () => {
    const broken = new File(['x'], 'drive.pdf');
    Object.defineProperty(broken, 'stream', { value: () => { throw new DOMException('denied', 'NotReadableError'); } });
    const originalReader = globalThis.FileReader;
    globalThis.FileReader = class { onerror: ((e: unknown) => void) | null = null; error = new Error('denied');
      readAsArrayBuffer() { queueMicrotask(() => this.onerror?.(this.error)); } } as unknown as typeof FileReader;
    try {
      const [result] = await snapshotSelection([broken], () => 100);
      expect(result.error).toMatch(/download it to the phone first/);
    } finally {
      globalThis.FileReader = originalReader;
    }
  });
});
