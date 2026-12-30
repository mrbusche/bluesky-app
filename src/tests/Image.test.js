import { fireEvent, render } from '@testing-library/svelte';
import { describe, expect, it, vi } from 'vite-plus/test';

import Image from '../lib/Image.svelte';

describe('Image', () => {
  it('applies loading defaults and forwards image attributes', async () => {
    const onload = vi.fn();
    const { container } = render(Image, { props: { src: 'image.jpg', alt: 'A photo', class: 'photo', onload } });
    const image = container.querySelector('img');

    expect(image.getAttribute('src')).toBe('image.jpg');
    expect(image.getAttribute('alt')).toBe('A photo');
    expect(image.getAttribute('class')).toBe('photo');
    expect(image.getAttribute('loading')).toBe('lazy');
    expect(image.getAttribute('decoding')).toBe('async');
    await fireEvent.load(image);
    expect(onload).toHaveBeenCalledOnce();
  });

  it('allows loading and decoding overrides', () => {
    const { container } = render(Image, { props: { alt: '', loading: 'eager', decoding: 'sync' } });
    const image = container.querySelector('img');

    expect(image.getAttribute('loading')).toBe('eager');
    expect(image.getAttribute('decoding')).toBe('sync');
  });
});
