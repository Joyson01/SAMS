/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VerificationWarningDialog, type MediaEvidence } from './MediaVerification';

const lateEvidence: MediaEvidence = {
  filename: 'class.jpg',
  capture_method: 'UPLOAD',
  needs_override: true,
  reuse: [],
  metadata: { device: 'Google Pixel 7' },
  verification: {
    status: 'TIME_MISMATCH',
    session: { date: '2026-12-10', start: '2026-12-10T10:00:00+05:30', end: '2026-12-10T11:00:00+05:30', timezone: 'Asia/Kolkata' },
    tolerance_minutes: 5,
    captured_at: '2026-12-10T14:35:00+05:30',
    capture_source: 'EXIF DateTimeOriginal',
    timezone_assumed: false,
    difference_minutes: 215,
    message: 'Captured 3 hours 35 minutes after the session ended.',
    notes: [],
  },
};

afterEach(cleanup);

function setup() {
  const handlers = { onCancel: vi.fn(), onReplace: vi.fn(), onChangeSession: vi.fn(), onOverride: vi.fn(), onClose: vi.fn() };
  render(<VerificationWarningDialog open items={[lateEvidence]} {...handlers} />);
  return handlers;
}

describe('VerificationWarningDialog', () => {
  it('shows the session, the detected capture and the status', () => {
    setup();
    expect(screen.getByRole('dialog', { name: 'Attendance verification warning' })).toBeTruthy();
    expect(screen.getByText('Time mismatch', { selector: 'dd' })).toBeTruthy();
    expect(screen.getByText('Captured 3 hours 35 minutes after the session ended.')).toBeTruthy();
    expect(screen.getByText(/Google Pixel 7/)).toBeTruthy();
  });

  it('offers cancel, replace and change-session actions', () => {
    const handlers = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel upload' }));
    fireEvent.click(screen.getByRole('button', { name: 'Upload different file' }));
    fireEvent.click(screen.getByRole('button', { name: 'Select different session' }));
    expect(handlers.onCancel).toHaveBeenCalledOnce();
    expect(handlers.onReplace).toHaveBeenCalledOnce();
    expect(handlers.onChangeSession).toHaveBeenCalledOnce();
  });

  it('requires a written reason of at least 10 characters to override', () => {
    const handlers = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Request override' }));
    const use = screen.getByRole('button', { name: 'Use with this reason' });
    const reason = screen.getByLabelText('Why should this media count for this session?');
    fireEvent.change(reason, { target: { value: 'too short' } });
    expect((use as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(reason, { target: { value: 'Taken in this lecture; phone clock was wrong' } });
    expect((use as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(use);
    expect(handlers.onOverride).toHaveBeenCalledWith('Taken in this lecture; phone clock was wrong');
  });
});
