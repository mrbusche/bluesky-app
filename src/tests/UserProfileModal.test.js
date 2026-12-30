import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import UserProfileModal from '../lib/UserProfileModal.svelte';

describe('UserProfileModal Component', () => {
  let mockAgent;
  let mockSession;

  beforeEach(() => {
    // Create mock agent with methods
    mockAgent = {
      getProfile: vi.fn(),
      follow: vi.fn(),
      deleteFollow: vi.fn(),
    };

    mockSession = {
      did: 'did:plc:test123',
      handle: 'test.bsky.social',
    };
  });

  afterEach(() => {
    vi.clearAllMocks();
    document.body.classList.remove('modal-open');
  });

  it('should not render when open is false', () => {
    const { container } = render(UserProfileModal, {
      props: { open: false, handle: 'test.bsky.social', agent: mockAgent },
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('should render when open is true', () => {
    render(UserProfileModal, {
      props: { open: true, handle: 'test.bsky.social', agent: mockAgent },
    });
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('should display loading state while fetching profile', () => {
    mockAgent.getProfile.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve({ data: {} }), 1000)));

    render(UserProfileModal, {
      props: { open: true, handle: 'test.bsky.social', agent: mockAgent },
    });

    expect(screen.getByRole('dialog')).toBeTruthy();
    const spinner = document.querySelector('.animate-spin');
    expect(spinner).toBeTruthy();
  });

  it('should display profile data after successful fetch', async () => {
    const mockProfile = {
      handle: 'test.bsky.social',
      displayName: 'Test User',
      description: 'Test bio',
      followersCount: 100,
      followsCount: 50,
      postsCount: 25,
      avatar: 'https://example.com/avatar.jpg',
    };

    mockAgent.getProfile.mockResolvedValue({ data: mockProfile });

    render(UserProfileModal, {
      props: { open: true, handle: 'test.bsky.social', agent: mockAgent },
    });

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeTruthy();
    });

    expect(screen.getByText('@test.bsky.social')).toBeTruthy();
    expect(screen.getByText('Test bio')).toBeTruthy();
    expect(screen.getByText(/100/)).toBeTruthy(); // followers
    expect(screen.getByText(/50/)).toBeTruthy(); // following
    expect(screen.getByText(/25/)).toBeTruthy(); // posts
  });

  it('should display error message on profile fetch failure', async () => {
    mockAgent.getProfile.mockRejectedValue(new Error('Failed to fetch'));

    render(UserProfileModal, {
      props: { open: true, handle: 'test.bsky.social', agent: mockAgent },
    });

    await waitFor(() => {
      expect(screen.getByText(/Failed to fetch/i)).toBeTruthy();
    });
  });

  it('keeps the newer profile loading when an aborted request rejects', async () => {
    let rejectOld;
    let resolveNew;
    mockAgent.getProfile
      .mockImplementationOnce(() => new Promise((_, reject) => (rejectOld = reject)))
      .mockImplementationOnce(() => new Promise((resolve) => (resolveNew = resolve)));

    const { rerender } = render(UserProfileModal, { props: { open: true, handle: 'old.test', agent: mockAgent } });
    const oldSignal = mockAgent.getProfile.mock.calls[0][1].signal;
    await rerender({ handle: 'new.test' });
    expect(oldSignal.aborted).toBe(true);

    rejectOld(new Error('old request failed'));
    await Promise.resolve();
    await tick();
    expect(document.querySelector('.animate-spin')).toBeTruthy();
    expect(screen.queryByText('old request failed')).toBeNull();
    resolveNew({ data: { handle: 'new.test', displayName: 'New User' } });
    await waitFor(() => expect(screen.getByText('New User')).toBeTruthy());
  });

  it('ignores a stale profile response even if the request does not honor cancellation', async () => {
    let resolveOld;
    mockAgent.getProfile
      .mockImplementationOnce(() => new Promise((resolve) => (resolveOld = resolve)))
      .mockResolvedValueOnce({ data: { handle: 'new.test', displayName: 'New User' } });

    const { rerender } = render(UserProfileModal, { props: { open: true, handle: 'old.test', agent: mockAgent } });
    await rerender({ handle: 'new.test' });
    await waitFor(() => expect(screen.getByText('New User')).toBeTruthy());
    resolveOld({ data: { handle: 'old.test', displayName: 'Old User' } });
    await Promise.resolve();
    await tick();
    expect(screen.queryByText('Old User')).toBeNull();
    expect(screen.getByText('New User')).toBeTruthy();
  });

  it('shows loading again when switching from a loaded profile', async () => {
    let resolveNew;
    mockAgent.getProfile
      .mockResolvedValueOnce({ data: { handle: 'old.test', displayName: 'Old User' } })
      .mockImplementationOnce(() => new Promise((resolve) => (resolveNew = resolve)));

    const { rerender } = render(UserProfileModal, { props: { open: true, handle: 'old.test', agent: mockAgent } });
    await waitFor(() => expect(screen.getByText('Old User')).toBeTruthy());
    await rerender({ handle: 'new.test' });
    expect(screen.queryByText('Old User')).toBeNull();
    expect(document.querySelector('.animate-spin')).toBeTruthy();
    resolveNew({ data: { handle: 'new.test', displayName: 'New User' } });
    await waitFor(() => expect(screen.getByText('New User')).toBeTruthy());
  });

  it('aborts a profile request when the dialog closes and refetches on reopening', async () => {
    mockAgent.getProfile
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValueOnce({ data: { handle: 'test.bsky.social', displayName: 'Test User' } });

    const { rerender } = render(UserProfileModal, { props: { open: true, handle: 'test.bsky.social', agent: mockAgent } });
    const signal = mockAgent.getProfile.mock.calls[0][1].signal;
    await rerender({ open: false });
    expect(signal.aborted).toBe(true);
    await rerender({ open: true });
    await waitFor(() => expect(screen.getByText('Test User')).toBeTruthy());
  });

  it('updates the follow control after following and unfollowing', async () => {
    mockAgent.getProfile.mockResolvedValue({ data: { did: 'did:plc:other', handle: 'test.bsky.social' } });
    mockAgent.follow.mockResolvedValue({ uri: 'at://follow/1' });
    mockAgent.deleteFollow.mockResolvedValue({});

    render(UserProfileModal, { props: { open: true, handle: 'test.bsky.social', agent: mockAgent, session: mockSession } });
    await fireEvent.click(await screen.findByRole('button', { name: 'Follow' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Following' })).toBeTruthy());
    expect(mockAgent.follow).toHaveBeenCalledWith('did:plc:other');
    await fireEvent.click(screen.getByRole('button', { name: 'Following' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Follow' })).toBeTruthy());
    expect(mockAgent.deleteFollow).toHaveBeenCalledWith('at://follow/1');
    expect(mockAgent.getProfile).toHaveBeenCalledTimes(1);
  });

  it('should display follow button when user is not following', async () => {
    const mockProfile = {
      handle: 'test.bsky.social',
      displayName: 'Test User',
      followersCount: 100,
      followsCount: 50,
      postsCount: 25,
      viewer: { following: undefined },
    };

    mockAgent.getProfile.mockResolvedValue({ data: mockProfile });

    render(UserProfileModal, {
      props: { open: true, handle: 'test.bsky.social', agent: mockAgent, session: mockSession },
    });

    await waitFor(() => {
      expect(screen.getByText('Follow')).toBeTruthy();
    });
  });

  it('should display following button when user is already following', async () => {
    const mockProfile = {
      handle: 'test.bsky.social',
      displayName: 'Test User',
      followersCount: 100,
      followsCount: 50,
      postsCount: 25,
      viewer: { following: 'at://did:plc:test/app.bsky.graph.follow/123' },
    };

    mockAgent.getProfile.mockResolvedValue({ data: mockProfile });

    render(UserProfileModal, {
      props: { open: true, handle: 'test.bsky.social', agent: mockAgent, session: mockSession },
    });

    await waitFor(() => {
      expect(screen.getByText('Following')).toBeTruthy();
    });
  });

  it('should not show follow button when session is not provided', async () => {
    const mockProfile = {
      handle: 'test.bsky.social',
      displayName: 'Test User',
      followersCount: 100,
      followsCount: 50,
      postsCount: 25,
    };

    mockAgent.getProfile.mockResolvedValue({ data: mockProfile });

    render(UserProfileModal, {
      props: { open: true, handle: 'test.bsky.social', agent: mockAgent, session: null },
    });

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeTruthy();
    });

    expect(screen.queryByText('Follow')).toBeNull();
    expect(screen.queryByText('Following')).toBeNull();
  });

  it('should have close button', () => {
    render(UserProfileModal, {
      props: { open: true, handle: 'test.bsky.social', agent: mockAgent },
    });

    const closeButton = screen.getByLabelText('Close');
    expect(closeButton).toBeTruthy();
  });

  it('should call onClose when close button is clicked', async () => {
    const onCloseMock = vi.fn();

    render(UserProfileModal, {
      props: { open: true, handle: 'test.bsky.social', agent: mockAgent, onClose: onCloseMock },
    });

    const closeButton = screen.getByLabelText('Close');
    await fireEvent.click(closeButton);

    expect(onCloseMock).toHaveBeenCalledTimes(1);
  });
});
