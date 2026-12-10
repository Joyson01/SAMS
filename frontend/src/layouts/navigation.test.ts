import { describe, expect, it } from 'vitest';
import { navigationGroups } from './navigation';

const groupsOf = (role: string) => navigationGroups(role).map(item => item.group);

describe('navigationGroups', () => {
  it('starts the admin sidebar at the dashboard', () => {
    expect(groupsOf('ADMIN')[0]).toBe('Workspace');
    expect(navigationGroups('ADMIN')[0].pages[0].id).toBe('dashboard');
    expect(groupsOf('ADMIN').indexOf('Teaching')).toBeGreaterThan(groupsOf('ADMIN').indexOf('Academics'));
  });

  it('starts faculty at teaching and students at their portal', () => {
    expect(navigationGroups('FACULTY')[0].pages[0].id).toBe('teacher-overview');
    expect(navigationGroups('STUDENT')[0].pages[0].id).toBe('student-overview');
    expect(navigationGroups('HOD')[0].pages[0].id).toBe('department');
  });

  it('keeps every permitted page exactly once', () => {
    for (const role of ['ADMIN', 'FACULTY', 'HOD', 'OPERATOR', 'STUDENT']) {
      const ids = navigationGroups(role).flatMap(item => item.pages.map(page => page.id));
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
