<script>
  import { browser } from '$app/environment';
  import { onDestroy } from 'svelte';

  const {
    open = $bindable(false),
    closeOnOverlay = true,
    closeOnEsc = true,
    ariaLabel = 'Dialog',
    containerClass = 'bg-gray-800 rounded-lg shadow-xl max-w-md w-full p-6',
    close,
    children,
  } = $props();

  let dialog = $state();

  function handleClose() {
    close?.();
  }

  function handleCancel(event) {
    event.preventDefault();
    if (closeOnEsc) handleClose();
  }

  function handleBackdropClick(event) {
    if (closeOnOverlay && event.target === event.currentTarget) handleClose();
  }

  $effect(() => {
    if (!browser || !dialog) return;

    document.body.classList.toggle('modal-open', !!open);
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    if (!open && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  });

  onDestroy(() => {
    if (browser) document.body.classList.remove('modal-open');
  });
</script>

{#if open}
  <dialog
    bind:this={dialog}
    aria-label={ariaLabel}
    aria-modal="true"
    class="m-auto max-h-[calc(100vh-2rem)] overflow-visible border-0 bg-transparent p-4"
    oncancel={handleCancel}
    onclick={handleBackdropClick}
  >
    <div class={containerClass}>
      {@render children?.()}
    </div>
  </dialog>
{/if}

<style>
  :global(body.modal-open) {
    overflow: hidden;
  }

  dialog::backdrop {
    background: rgb(0 0 0 / 75%);
  }
</style>
