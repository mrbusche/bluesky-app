import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';

const login = vi.hoisted(() => vi.fn());
vi.mock('../lib/auth.svelte.js', () => ({ auth: { login, error: null } }));

import LoginForm from '../lib/LoginForm.svelte';

describe('LoginForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('redirects with the entered handle without requesting a password', async () => {
    login.mockResolvedValue({ success: false, error: 'Authorization denied' });
    render(LoginForm);
    expect(screen.queryByLabelText(/password/i)).toBeNull();
    await fireEvent.input(screen.getByLabelText(/Bluesky Handle/i), { target: { value: '  test.bsky.social  ' } });
    await fireEvent.click(screen.getByRole('button', { name: /login/i }));
    await waitFor(() => expect(login).toHaveBeenCalledWith('test.bsky.social'));
    expect(await screen.findByText('Authorization denied')).toBeTruthy();
  });
});
