export type AttendanceKind = 'theory' | 'practical' | 'activity';

export const attendanceKindLabel: Record<AttendanceKind, string> = {
  theory: 'Theory',
  practical: 'Practical',
  activity: 'Activity',
};
