import { BookOpen, CalendarDays, Camera, ChartNoAxesColumn, ClipboardCheck, FileText, GraduationCap, Image, LayoutDashboard, MessageCircle, ScanFace, Settings, ShieldCheck, UserRound, Users, UsersRound } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

interface Page {
  id: string;
  label: string;
  group: string;
  icon: LucideIcon;
  roles: string[];
}
const staff = ['ADMIN', 'FACULTY', 'OPERATOR'];
const academic = ['ADMIN', 'FACULTY', 'HOD'];
const student = ['STUDENT'];
export const pages: Page[] = [
  { id: 'dashboard', label: 'Dashboard', group: 'Workspace', icon: LayoutDashboard, roles: ['ADMIN', 'OPERATOR'] },
  { id: 'department', label: 'Department', group: 'Workspace', icon: LayoutDashboard, roles: ['HOD'] },
  { id: 'students', label: 'Students', group: 'Workspace', icon: Users, roles: staff },
  { id: 'users', label: 'User accounts', group: 'Workspace', icon: UsersRound, roles: ['ADMIN'] },
  { id: 'attendance', label: 'Attendance sessions', group: 'Attendance', icon: ClipboardCheck, roles: staff },
  { id: 'live', label: 'Live attendance', group: 'Attendance', icon: Camera, roles: staff },
  { id: 'media', label: 'Photo attendance', group: 'Attendance', icon: Image, roles: staff },
  { id: 'reports', label: 'Attendance reports', group: 'Attendance', icon: ChartNoAxesColumn, roles: staff },
  { id: 'timetable', label: 'Timetable', group: 'Academics', icon: CalendarDays, roles: staff },
  { id: 'subjects', label: 'Courses & rooms', group: 'Academics', icon: BookOpen, roles: ['ADMIN'] },
  { id: 'classroom', label: 'Classroom', group: 'Academics', icon: GraduationCap, roles: academic },
  { id: 'semester-results', label: 'Semester marksheets', group: 'Academics', icon: FileText, roles: academic },
  { id: 'enrollment', label: 'Face enrollment', group: 'Recognition', icon: ScanFace, roles: staff },
  { id: 'recognition-test', label: 'Recognition test', group: 'Recognition', icon: Camera, roles: ['ADMIN'] },
  { id: 'anonymous-detection', label: 'Anonymous detection', group: 'Recognition', icon: Image, roles: ['ADMIN', 'FACULTY'] },
  { id: 'audit', label: 'Audit logs', group: 'System', icon: ShieldCheck, roles: ['ADMIN'] },
  { id: 'settings', label: 'Settings', group: 'System', icon: Settings, roles: ['ADMIN'] },
  { id: 'student-profile', label: 'Profile', group: 'Student portal', icon: UserRound, roles: student },
  { id: 'my-attendance', label: 'Attendance', group: 'Student portal', icon: ChartNoAxesColumn, roles: student },
  { id: 'my-timetable', label: 'Timetable', group: 'Student portal', icon: CalendarDays, roles: student },
  { id: 'classmates', label: 'Class space', group: 'Student portal', icon: BookOpen, roles: student },
  { id: 'messages', label: 'Messages', group: 'Student portal', icon: MessageCircle, roles: student },
];

export function permittedPage(id: string, role: string) {
  if (pages.some(page => page.id === id && page.roles.includes(role))) return id;
  if (role === 'STUDENT') return id === 'classroom' ? 'classmates' : 'student-profile';
  if (role === 'FACULTY') return 'attendance';
  if (role === 'HOD') return 'department';
  return ['ADMIN', 'OPERATOR'].includes(role) ? 'dashboard' : '';
}

// The existing recognition control installs the shared Sakuga core via index.html.
export function accentNavigation(control: HTMLElement) {
  const fx = (window as Window & { SakugaFX?: {
    kira: (x: number, y: number, options: { r: number; life: number; col: string }) => void;
  } }).SakugaFX;
  const icon = control.querySelector('svg');
  if (!fx || !icon || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const bounds = icon.getBoundingClientRect();
  fx.kira(bounds.right + window.scrollX, bounds.top + window.scrollY, {
    r: 6, life: 0.23, col: getComputedStyle(control).color,
  });
}
