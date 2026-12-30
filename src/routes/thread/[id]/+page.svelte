<script>
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { onMount } from 'svelte';

  import { auth } from '#lib/auth.svelte.js';
  import ThreadContent from '#lib/ThreadContent.svelte';
  import UserProfileModal from '#lib/UserProfileModal.svelte';

  import '../../../app.css';

  let showProfile = $state(false);
  let profileHandle = $state('');
  let refresh = $state(0);

  const uri = $derived(decodeURIComponent(page.params.id));

  onMount(async () => {
    await auth.init();
    if (!auth.session) {
      goto('/');
      return;
    }
  });

  function handleUserProfile(handle) {
    profileHandle = handle;
    showProfile = true;
  }
</script>

<UserProfileModal
  open={showProfile}
  handle={profileHandle}
  agent={auth.agent}
  session={auth.session}
  onClose={() => (showProfile = false)}
/>

<div class="min-h-screen bg-gray-900 pb-12 text-gray-200">
  <header class="sticky top-0 z-10 flex items-center space-x-4 border-b border-gray-700 bg-gray-900/95 p-4 backdrop-blur-sm">
    <a href="/" class="flex items-center font-bold text-blue-400 transition-colors hover:text-blue-300">
      <span class="mr-1 text-xl">&larr;</span> Back to Feed
    </a>
    <h2 class="text-xl font-bold text-white">Thread</h2>
  </header>

  <div class="mx-auto max-w-2xl">
    {#snippet loadingIndicator()}
      <div class="flex justify-center py-12">
        <div class="h-8 w-8 animate-spin rounded-full border-4 border-blue-400 border-t-transparent"></div>
      </div>
    {/snippet}
    {#if auth.agent && uri}
      {#key uri}
        {#key auth.agent}
          {#key refresh}
            <svelte:boundary>
              <ThreadContent {uri} agent={auth.agent} session={auth.session} onprofile={handleUserProfile} onrefresh={() => refresh++} />
              {#snippet pending()}
                {@render loadingIndicator()}
              {/snippet}
            </svelte:boundary>
          {/key}
        {/key}
      {/key}
    {:else}
      {@render loadingIndicator()}
    {/if}
  </div>
</div>
