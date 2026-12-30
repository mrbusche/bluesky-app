<script>
  import VideoPlayer from './VideoPlayer.svelte';

  const { playlist, poster = '', alt = 'Animated GIF', aspectRatio, ...rest } = $props();
</script>

<VideoPlayer {playlist} {poster} {aspectRatio} controls={false} muted loop aria-label={alt} {...rest} />
