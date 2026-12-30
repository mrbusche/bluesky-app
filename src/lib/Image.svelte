<script>
  const { alt, loading = 'lazy', decoding = 'async', aspectRatio, ...rest } = $props();
</script>

<img
  {alt}
  {loading}
  {decoding}
  {...rest}
  style:aspect-ratio={aspectRatio?.width > 0 && aspectRatio?.height > 0 ? `${aspectRatio.width} / ${aspectRatio.height}` : undefined}
/>
