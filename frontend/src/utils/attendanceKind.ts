export type AttendanceKind = 'theory' | 'practical' | 'activity';

export const attendanceKindLabel: Record<AttendanceKind, string> = {
  theory: 'Theory',
  practical: 'Practical',
  activity: 'Activity',
};

export function subjectAttendanceTone(rate: number) {
  if (rate > 80) return { label: 'Above 80%', className: 'border-success-border bg-success-soft text-success' };
  if (rate < 75) return { label: 'Below 75%', className: 'border-danger-border bg-danger-soft text-danger' };
  return { label: '75% to 80%', className: 'border-warning-border bg-warning-soft text-warning' };
}
