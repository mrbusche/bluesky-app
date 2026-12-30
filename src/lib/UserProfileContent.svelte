<script>
  import { getAbortSignal } from 'svelte';

  import Image from './Image.svelte';

  let { handle, agent, session } = $props();

  let result = $derived(await loadProfile(handle, agent, getAbortSignal()));
  let profile = $derived(result.profile);
  let error = $state('');
  let isFollowing = $state(false);

  async function loadProfile(actor, currentAgent, signal) {
    try {
      const response = await currentAgent.getProfile({ actor }, { signal });
      return { profile: response.data, error: '' };
    } catch (e) {
      if (e?.name === 'AbortError' || signal.aborted) return { profile: null, error: '' };
      console.error('Profile fetch error:', e);
      return { profile: null, error: e?.message || 'Failed to load profile.' };
    }
  }

  async function follow() {
    const profile = result.profile;
    if (!profile || !session || !agent) return;
    error = '';
    isFollowing = true;
    try {
      const { uri } = await agent.follow(profile.did);
      result = { ...result, profile: { ...profile, viewer: { ...profile.viewer, following: uri } } };
    } catch (e) {
      console.error('Follow error:', e);
      error = e?.message || 'Failed to follow user.';
    } finally {
      isFollowing = false;
    }
  }

  async function unfollow() {
    const profile = result.profile;
    if (!profile || !session || !profile.viewer?.following) return;
    error = '';
    isFollowing = true;
    try {
      await agent.deleteFollow(profile.viewer.following);
      result = { ...result, profile: { ...profile, viewer: { ...profile.viewer, following: undefined } } };
    } catch (e) {
      console.error('Unfollow error:', e);
      error = e?.message || 'Failed to unfollow user.';
    } finally {
      isFollowing = false;
    }
  }
</script>

{#if profile}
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
{:else if result.error}
  <p class="py-4 text-center text-red-400">{result.error}</p>
{/if}
