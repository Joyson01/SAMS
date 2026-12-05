/** @vitest-environment jsdom */
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { apiClient } from '../services/api';
import ChatAttachment from './ChatAttachment';

vi.mock('../services/api', () => ({ apiClient: { get: vi.fn() } }));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

test('opening a shared Word document shows the preview and offers the original download', async () => {
  // jsdom does not implement the browser's native dialog methods.
  const original = Object.getOwnPropertyDescriptors(HTMLDialogElement.prototype);
  const methods = {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
  };
  Object.defineProperties(HTMLDialogElement.prototype, methods);
  try {
    const user = userEvent.setup();
    const download = vi.fn();
    const previewChanged = vi.fn();
    const path = '/whatscat/groups/example/attachments/example';
    vi.mocked(apiClient.get).mockResolvedValue({ data: [{ label: 'Paragraph', value: 'Synthetic lab notes' }] });
    render(<ChatAttachment filename="Lab notes.docx" details="Shared by QA" path={path}
      onDownload={download} onPreviewChange={previewChanged} />);

    await user.click(screen.getByRole('button', { name: 'Preview Lab notes.docx' }));
    const dialog = await screen.findByRole('dialog', { name: 'Lab notes.docx' });
    expect(await within(dialog).findByText('Synthetic lab notes')).toBeTruthy();
    expect(apiClient.get).toHaveBeenCalledWith(path + '/office', { signal: expect.any(AbortSignal) });
    await user.click(within(dialog).getByRole('button', { name: 'Download file' }));
    expect(download).toHaveBeenCalledTimes(1);

    await user.click(within(dialog).getByRole('button', { name: 'Close dialog' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(previewChanged.mock.calls).toEqual([[true], [false]]);
  } finally {
    cleanup();
    for (const method of Object.keys(methods)) {
      if (original[method]) Object.defineProperty(HTMLDialogElement.prototype, method, original[method]);
      else Reflect.deleteProperty(HTMLDialogElement.prototype, method);
    }
  }
});
