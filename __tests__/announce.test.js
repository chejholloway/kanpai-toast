import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * Screen readers only announce changes to live regions they already know
 * about, so the regions have to be in the page before the first toast is.
 */
async function loadToast() {
  vi.resetModules();
  return (await import('../src/index.js')).default;
}

beforeEach(() => {
  document.body.innerHTML = '';
});

afterEach(() => {
  vi.restoreAllMocks();
});

const regionCount = () => document.querySelectorAll('.kanpai-region').length;

describe('live regions exist before the first toast', () => {
  it('creates both, empty, on import', async () => {
    await loadToast();

    expect(document.querySelector('.kanpai-region--polite')?.childElementCount).toBe(0);
    expect(document.querySelector('.kanpai-region--assertive')?.childElementCount).toBe(0);
  });

  it('puts the first toast into the region that was already there', async () => {
    const toast = await loadToast();
    const region = document.querySelector('.kanpai-region--polite');

    toast('hello', { duration: 0 });

    expect(region.querySelectorAll('.kanpai')).toHaveLength(1);
    expect(regionCount()).toBe(2);
  });

  it('waits for DOMContentLoaded when imported before <body> exists', async () => {
    const body = vi.spyOn(document, 'body', 'get').mockReturnValue(null);
    await loadToast();
    expect(regionCount()).toBe(0);

    body.mockRestore();
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(regionCount()).toBe(2);
  });

  it('recreates them on demand if the page wiped the body', async () => {
    const toast = await loadToast();
    document.body.innerHTML = '';

    toast('hello', { duration: 0 });

    expect(regionCount()).toBe(2);
    expect(document.querySelectorAll('.kanpai')).toHaveLength(1);
  });
});
