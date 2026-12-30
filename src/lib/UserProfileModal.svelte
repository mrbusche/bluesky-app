<script>
  import { getAbortSignal } from 'svelte';

  import Image from './Image.svelte';
  import Modal from './Modal.svelte';

  // Props
  let { open = $bindable(false), handle = '', agent = null, session = null, onClose } = $props();

  // Local state
  let isLoading = $state(false);
  let error = $state('');
  let profile = $state(null);
  let isFollowing = $state(false);

  async function loadProfile(actor, currentAgent, signal) {
    isLoading = true;
    error = '';
    profile = null;
    const isCurrent = () => !signal.aborted && open && handle === actor && agent === currentAgent;
    try {
      const response = await currentAgent.getProfile({ actor }, { signal });
      if (isCurrent()) profile = response.data;
    } catch (e) {
      if (e?.name === 'AbortError' || !isCurrent()) return;
      console.error('Profile fetch error:', e);
      error = e?.message || 'Failed to load profile.';
    } finally {
      if (isCurrent()) isLoading = false;
    }
  }

  // Refetch whenever opened or handle changes
  $effect(() => {
    if (open && handle && agent) {
      loadProfile(handle, agent, getAbortSignal());
    }
  });

  function close() {
    onClose?.();
  }

  async function follow() {
    if (!profile || !session || !agent) return;
    error = '';
    isFollowing = true;
    try {
      const { uri } = await agent.follow(profile.did);
      profile = {
        ...profile,
        viewer: { ...profile.viewer, following: uri },
      };
    } catch (e) {
      console.error('Follow error:', e);
      error = e?.message || 'Failed to follow user.';
    } finally {
      isFollowing = false;
    }
  }

  async function unfollow() {
    if (!profile || !session || !profile.viewer?.following) return;
    error = '';
    isFollowing = true;
    try {
      await agent.deleteFollow(profile.viewer.following);
      profile = { ...profile, viewer: { ...profile.viewer, following: undefined } };
    } catch (e) {
      console.error('Unfollow error:', e);
      error = e?.message || 'Failed to unfollow user.';
    } finally {
      isFollowing = false;
    }
  }
</script>

<Modal bind:open {close} ariaLabel="Profile dialog">
  <div class="mb-4 flex items-start justify-between">
    <h2 id="profile-dialog-title" class="text-xl font-bold text-blue-400">Profile</h2>
    <button type="button" onclick={close} class="text-2xl leading-none text-gray-400 hover:text-white" aria-label="Close">&times;</button>
  </div>

  {#if isLoading}
    <div class="flex items-center justify-center py-8">
      <div class="h-8 w-8 animate-spin rounded-full border-4 border-blue-400 border-t-transparent"></div>
    </div>
  {:else if profile}
    <div class="space-y-4">
      <div class="flex items-center space-x-4">
        <Image
          src={profile.avatar || 'https://placehold.co/64x64/1a202c/ffffff?text=?'}
          alt={profile.displayName}
          class="h-16 w-16 rounded-full bg-gray-600"
        />
        <div class="flex-1">
          <h3 class="text-lg font-bold text-white">{profile.displayName || profile.handle}</h3>
          <p class="text-sm text-gray-400">@{profile.handle}</p>
        </div>
      </div>

      {#if profile.description}
        <p class="break-words whitespace-pre-wrap text-white">{profile.description}</p>
      {/if}

      <div class="flex space-x-4 text-sm text-gray-400">
        <span><strong class="text-white">{profile.followersCount || 0}</strong> followers</span>
        <span><strong class="text-white">{profile.followsCount || 0}</strong> following</span>
        <span><strong class="text-white">{profile.postsCount || 0}</strong> posts</span>
      </div>

      {#if session}
        {#if !profile.viewer?.following}
          <button
            onclick={follow}
            disabled={isFollowing}
            type="button"
            class="w-full rounded-md bg-blue-600 px-4 py-2 font-bold text-white transition duration-150 ease-in-out hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-800"
          >
            {#if isFollowing}
              Following...
            {:else}
              Follow
            {/if}
          </button>
        {:else}
          <button
            onclick={unfollow}
            disabled={isFollowing}
            type="button"
            class="w-full rounded-md bg-green-600 px-4 py-2 font-bold text-white transition duration-150 ease-in-out hover:bg-green-700 disabled:cursor-not-allowed disabled:bg-green-800"
          >
            {#if isFollowing}
              Unfollowing...
            {:else}
              Following
            {/if}
          </button>
        {/if}
      {/if}

      {#if error}
        <p class="text-center text-sm text-red-400">{error}</p>
      {/if}
    </div>
  {:else if error}
    <p class="py-4 text-center text-red-400">{error}</p>
  {/if}
</Modal>
