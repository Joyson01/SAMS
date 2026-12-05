/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { login, type AuthUser } from '../../services/authApi';
import { AuthPage } from './AuthPage';

vi.mock('../../services/authApi', () => ({ login: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

test('a failed sign-in leaves the form available and a successful retry opens the workspace', async () => {
  const account: AuthUser = {
    id: 'synthetic-student', username: 'campus_qa', email: 'campus-qa@example.org',
    full_name: 'Campus QA', role: 'STUDENT', is_active: true, created_at: '2026-12-01T00:00:00Z',
  };
  vi.mocked(login).mockRejectedValueOnce(new Error('Rejected')).mockResolvedValueOnce(account);
  const onLogin = vi.fn();
  const user = userEvent.setup();
  render(<AuthPage onLogin={onLogin} />);

  await user.type(screen.getByLabelText('Username or email'), 'campus_qa');
  await user.type(screen.getByLabelText('Password'), 'wrong-password');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  expect((await screen.findByRole('alert')).textContent).toBeTruthy();
  expect(onLogin).not.toHaveBeenCalled();

  const password = screen.getByLabelText('Password');
  await user.clear(password);
  await user.type(password, 'example-password');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(login).toHaveBeenLastCalledWith('campus_qa', 'example-password');
  expect(onLogin).toHaveBeenCalledExactlyOnceWith(account);
  expect(screen.queryByRole('alert')).toBeNull();
});
