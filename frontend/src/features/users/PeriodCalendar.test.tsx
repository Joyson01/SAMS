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
  const columns = within(grid).getAllByRole('columnheader');
  expect(columns.map(header => header.textContent)).toEqual([
    'Time', 'Mon30/11/2026', 'Tue01/12/2026', 'Wed02/12/2026', 'Thu03/12/2026',
    'Fri04/12/2026', 'Sat05/12/2026', 'Sun06/12/2026',
  ]);
  const timeRow = within(grid).getByRole('rowheader', { name: /09:00.*10:00/ }).closest('tr')!;
  const dayCells = within(timeRow).getAllByRole('cell');
  expect(dayCells[0].textContent).toBe('');
  expect(dayCells[3].contains(course)).toBe(true);
  expect(course.textContent).toContain('Present');
  await user.click(course);
  expect(course.closest('details')?.open).toBe(true);

  await user.click(screen.getByRole('button', { name: 'Next week' }));
  expect(screen.getByText('No recorded attendance this week.')).toBeTruthy();
  expect(within(grid).queryByText('SEAM (SL)')).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Previous week' }));
  expect(within(grid).getByText('SEAM (SL)')).toBeTruthy();
});

test('the time column shows the first end time when longer classes share the same start', () => {
  vi.setSystemTime(new Date(2026, 11, 3, 12));
  render(<PeriodCalendar records={[
    { id: 'lab', date: '2026-12-01', subject: 'Deep Learning', session_type: 'practical', status: 'PRESENT', start_time: '14:15', end_time: '16:15' },
    { id: 'lecture', date: '2026-12-03', subject: 'SEAM - AS (SL)', status: 'ABSENT', start_time: '14:15', end_time: '15:15' },
  ]} />);

  const row = screen.getByRole('rowheader', { name: /14:15.*15:15/ }).closest('tr')!;
  const dayCells = within(row).getAllByRole('cell');
  expect(dayCells[1].textContent).not.toContain('Until 16:15');
  expect(dayCells[3].textContent).toContain('Absent');
  expect(dayCells[3].textContent).not.toContain('Until 15:15');
  const nextRow = screen.getByRole('rowheader', { name: /15:15.*16:15/ }).closest('tr')!;
  expect(within(nextRow).getAllByRole('cell')[1].textContent).toContain('Practical continued');
  expect(within(nextRow).getAllByRole('cell')[3].textContent).toBe('');
});
