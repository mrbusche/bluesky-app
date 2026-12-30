<script>
  import { getAbortSignal } from 'svelte';

  import SafeFeedPost from './SafeFeedPost.svelte';
  import { flattenThread, getFeedItemKey, toggleLike as toggleLikeUtil } from './utils.js';

  let { uri, agent, session, onprofile, onrefresh } = $props();

  let result = $derived(await loadThread(uri, agent, getAbortSignal()));

  async function loadThread(currentUri, currentAgent, signal) {
    try {
      const { data } = await currentAgent.getPostThread({ uri: currentUri }, { signal });
      return { posts: data.thread ? flattenThread(data.thread) : [], error: '', signal };
    } catch (error) {
      if (error?.name === 'AbortError' || signal.aborted) return { posts: [], error: '', signal };
      console.error('Fetch thread error:', error);
      return { posts: [], error: 'Failed to fetch thread data.', signal };
    }
  }

  async function toggleLike({ item }) {
    if (!session || !agent) return;
    const signal = result.signal;
    try {
      await toggleLikeUtil(agent, item.post, (uri, changes) => {
        if (signal.aborted) return;
        result = {
          ...result,
          posts: result.posts.map((entry) => (entry.post.uri === uri ? { ...entry, post: { ...entry.post, ...changes } } : entry)),
        };
      });
    } catch {
      if (!signal.aborted) onrefresh();
    }
  }
</script>

{#if result.error}
  <div class="p-8 text-center text-red-400">{result.error}</div>
  <div class="text-center">
    <a href="/" class="text-blue-400 hover:underline">Return home</a>
  </div>
{:else}
  {#each result.posts as item (getFeedItemKey(item))}
    <SafeFeedPost {item} isThreadView={true} onlike={toggleLike} onprofile={(e) => onprofile(e.handle)} />
    {#if item !== result.posts[result.posts.length - 1]}
      <div class="mx-auto my-0 h-4 w-0.5 bg-gray-700"></div>
    {/if}
  {/each}

  <div class="p-8 text-center text-sm text-gray-500">End of thread</div>
{/if}
