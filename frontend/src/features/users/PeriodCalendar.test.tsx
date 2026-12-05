/** @vitest-environment jsdom */
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { PeriodCalendar } from './PeriodCalendar';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test('students can expand a course name and browse between weeks', async () => {
  vi.setSystemTime(new Date(2026, 11, 3, 12));
  const user = userEvent.setup();
  render(<PeriodCalendar records={[{
    id: 'synthetic-period', date: '2026-12-03', subject: 'SEAM - AS (SL)',
    subject_name: 'Software Engineering and Agile Methodology',
    status: 'MANUAL_PRESENT', start_time: '09:00:00', end_time: '10:00:00',
  }]} />);

  const grid = screen.getByRole('region', { name: 'Weekly attendance grid' });
  const course = within(grid).getByLabelText('Show subject name: Software Engineering and Agile Methodology (SL)');
  expect(course.textContent).toContain('Present');
  await user.click(course);
  expect(course.closest('details')?.open).toBe(true);

  await user.click(screen.getByRole('button', { name: 'Next week' }));
  expect(screen.getByText('No recorded attendance this week.')).toBeTruthy();
  expect(within(grid).queryByText('SEAM (SL)')).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Previous week' }));
  expect(within(grid).getByText('SEAM (SL)')).toBeTruthy();
});
