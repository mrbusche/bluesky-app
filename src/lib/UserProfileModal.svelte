<script>
  import Modal from './Modal.svelte';
  import UserProfileContent from './UserProfileContent.svelte';

  let { open = $bindable(false), handle = '', agent = null, session = null, onClose } = $props();

  function close() {
    onClose?.();
  }
</script>

<Modal bind:open {close} ariaLabel="Profile dialog">
  <div class="mb-4 flex items-start justify-between">
    <h2 id="profile-dialog-title" class="text-xl font-bold text-blue-400">Profile</h2>
    <button type="button" onclick={close} class="text-2xl leading-none text-gray-400 hover:text-white" aria-label="Close">&times;</button>
  </div>

  {#if open && handle && agent}
    {#key handle}
      {#key agent}
        <svelte:boundary>
          <UserProfileContent {handle} {agent} {session} />
          {#snippet pending()}
            <div class="flex items-center justify-center py-8">
              <div class="h-8 w-8 animate-spin rounded-full border-4 border-blue-400 border-t-transparent"></div>
            </div>
          {/snippet}
        </svelte:boundary>
      {/key}
    {/key}
  {/if}
</Modal>
