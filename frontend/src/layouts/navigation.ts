import { BookOpen, Cat, CalendarDays, Camera, ChartNoAxesColumn, ClipboardCheck, FileText, GraduationCap, Image, LayoutDashboard, MessageCircle, ScanFace, Settings, ShieldCheck, UserRound, Users, UsersRound } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { loadRecognitionEffects } from '../utils/recognitionEffects';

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
  { id: 'student-overview', label: 'Overview', group: 'Student portal', icon: LayoutDashboard, roles: student },
  { id: 'dashboard', label: 'Dashboard', group: 'Workspace', icon: LayoutDashboard, roles: ['ADMIN', 'OPERATOR'] },
  { id: 'department', label: 'Department', group: 'Workspace', icon: LayoutDashboard, roles: ['HOD'] },
  { id: 'teacher-overview', label: 'Overview', group: 'Teaching', icon: LayoutDashboard, roles: ['FACULTY'] },
  { id: 'teacher-timetable', label: 'My timetable', group: 'Teaching', icon: CalendarDays, roles: ['FACULTY'] },
  { id: 'teacher-classes', label: 'My classes', group: 'Teaching', icon: Users, roles: ['FACULTY'] },
  { id: 'teacher-logbook', label: 'Teaching logbook', group: 'Teaching', icon: BookOpen, roles: ['FACULTY', 'ADMIN'] },
  { id: 'teaching-admin', label: 'Lecture assignments', group: 'Academics', icon: CalendarDays, roles: ['ADMIN'] },
  { id: 'marks', label: 'Marks', group: 'Academics', icon: GraduationCap, roles: ['STUDENT', 'ADMIN', 'FACULTY'] },
  { id: 'events', label: 'Events', group: 'Academics', icon: CalendarDays, roles: ['STUDENT', 'ADMIN', 'FACULTY'] },
  { id: 'academic-notices', label: 'Notifications', group: 'Account', icon: MessageCircle, roles: ['STUDENT', 'FACULTY'] },
  { id: 'teacher-profiles', label: 'Teacher profiles', group: 'Workspace', icon: Users, roles: ['ADMIN'] },
  { id: 'teacher-profile', label: 'My profile', group: 'Account', icon: UserRound, roles: ['FACULTY'] },
  { id: 'preferences', label: 'Settings', group: 'Account', icon: Settings, roles: ['STUDENT', 'FACULTY'] },
  { id: 'students', label: 'Students', group: 'Workspace', icon: Users, roles: staff },
  { id: 'users', label: 'User accounts', group: 'Workspace', icon: UsersRound, roles: ['ADMIN'] },
  { id: 'attendance', label: 'Attendance sessions', group: 'Attendance', icon: ClipboardCheck, roles: staff },
  { id: 'live', label: 'Live attendance', group: 'Attendance', icon: Camera, roles: staff },
  { id: 'media', label: 'Photo attendance', group: 'Attendance', icon: Image, roles: staff },
  { id: 'reports', label: 'Attendance reports', group: 'Attendance', icon: ChartNoAxesColumn, roles: staff },
  { id: 'timetable', label: 'Timetable', group: 'Academics', icon: CalendarDays, roles: ['ADMIN','OPERATOR'] },
  { id: 'subjects', label: 'Courses & rooms', group: 'Academics', icon: BookOpen, roles: ['ADMIN'] },
  { id: 'classroom', label: 'Classroom', group: 'Academics', icon: GraduationCap, roles: academic },
  { id: 'semester-results', label: 'Semester marksheets', group: 'Academics', icon: FileText, roles: academic },
  { id: 'enrollment', label: 'Face enrollment', group: 'Recognition', icon: ScanFace, roles: staff },
  { id: 'recognition-test', label: 'Recognition test', group: 'Recognition', icon: Camera, roles: ['ADMIN'] },
  { id: 'anonymous-detection', label: 'Anonymous detection', group: 'Recognition', icon: Image, roles: ['ADMIN', 'FACULTY'] },
  { id: 'audit', label: 'Audit logs', group: 'System', icon: ShieldCheck, roles: ['ADMIN'] },
  { id: 'settings', label: 'Settings', group: 'System', icon: Settings, roles: ['ADMIN'] },
  { id: 'student-profile', label: 'My profile', group: 'Student portal', icon: UserRound, roles: student },
  { id: 'my-attendance', label: 'Attendance', group: 'Student portal', icon: ChartNoAxesColumn, roles: student },
  { id: 'my-timetable', label: 'Timetable', group: 'Student portal', icon: CalendarDays, roles: student },
  { id: 'classmates', label: 'Class space', group: 'Student portal', icon: BookOpen, roles: student },
  { id: 'messages', label: 'WhatsCat', group: 'Workspace', icon: Cat, roles: ['STUDENT', 'FACULTY', 'ADMIN'] },
];

// Faculty work starts from teaching; everyone else starts from their workspace.
const facultyGroups = ['Teaching', 'Attendance', 'Academics', 'Workspace', 'Recognition', 'Account'];
const defaultGroups = ['Student portal', 'Workspace', 'Attendance', 'Academics', 'Teaching', 'Recognition', 'Account', 'System'];

/** Sidebar sections for a role, in display order, each with its pages. */
export function navigationGroups(role: string) {
  const rolePages = pages.filter(page => page.roles.includes(role));
  const order = role === 'FACULTY' ? facultyGroups : defaultGroups;
  const rank = (group: string) => (order.indexOf(group) + order.length + 1) % (order.length + 1);
  return [...new Set(rolePages.map(page => page.group))]
    .sort((a, b) => rank(a) - rank(b))
    .map(group => ({ group, pages: rolePages.filter(page => page.group === group) }));
}

export function permittedPage(id: string, role: string) {
  if (pages.some(page => page.id === id && page.roles.includes(role))) return id;
  if (role === 'STUDENT') return id === 'classroom' ? 'classmates' : 'student-overview';
  if (role === 'FACULTY') return 'teacher-overview';
  if (role === 'HOD') return 'department';
  return ['ADMIN', 'OPERATOR'].includes(role) ? 'dashboard' : '';
}

export function accentNavigation(control: HTMLElement) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  void loadRecognitionEffects().then(fx => {
    const icon = control.querySelector('svg');
    if (!fx || !control.isConnected || !icon) return;
    const bounds = icon.getBoundingClientRect();
    fx.kira(bounds.right + window.scrollX, bounds.top + window.scrollY, {
      r: 6, life: 0.23, col: getComputedStyle(control).color,
    });
  });
}
