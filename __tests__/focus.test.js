import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * Keyboard and focus paths: Alt+T, focus restoration, and the ways focus
 * interacts with the auto-dismiss timer. Rendering, routing and timing
 * basics live in index.test.js.
 */
async function loadToast() {
  vi.resetModules();
  return (await import('../src/index.js')).default;
}

async function freshToast() {
  document.body.innerHTML = '';
  return loadToast();
}

function addButton(label) {
  const button = document.createElement('button');
  button.textContent = label;
  document.body.appendChild(button);
  return button;
}

/** Dispatches from the focused element, as a browser would. */
function press(init) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  document.activeElement.dispatchEvent(event);
  return event;
}

const pressAltT = (init = {}) => press({ key: 't', code: 'KeyT', altKey: true, ...init });
const pressEscape = () => press({ key: 'Escape' });
const focusedToastId = () => document.activeElement.closest('.kanpai')?.dataset.toastId;
const closeButtonOf = (id) => document.querySelector(`[data-toast-id="${id}"] .kanpai__close`);

beforeEach(() => {
  vi.useFakeTimers();
  window.matchMedia = vi.fn().mockReturnValue({ matches: false });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Alt+T', () => {
  it('focuses the close button of the most recent toast', async () => {
    const toast = await freshToast();
    toast('first', { duration: 0 });
    const latest = toast('second', { duration: 0 });

    const event = pressAltT();

    expect(document.activeElement).toBe(closeButtonOf(latest));
    expect(event.defaultPrevented).toBe(true);
  });

  it('picks the most recent toast even when it is in the other live region', async () => {
    const toast = await freshToast();
    toast.error('assertive, comes later in the DOM', { duration: 0 });
    const latest = toast.info('polite, but newer', { duration: 0 });

    pressAltT();

    expect(focusedToastId()).toBe(latest);
  });

  it('leaves the event and focus alone when there are no toasts', async () => {
    await freshToast();
    const button = addButton('page');
    button.focus();

    const event = pressAltT();

    expect(event.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it.each([
    ['T without Alt', { altKey: false }],
    ['Alt with another key', { key: 'r', code: 'KeyR' }],
    ['Ctrl+Alt+T (also how Windows reports AltGr+T)', { ctrlKey: true }],
    ['Cmd+Option+T', { metaKey: true }],
    ['Alt+Y on Dvorak, which sits on the physical T key', { key: 'y' }],
  ])('ignores %s', async (_label, init) => {
    const toast = await freshToast();
    toast('hello', { duration: 0 });

    const event = pressAltT(init);

    expect(event.defaultPrevented).toBe(false);
    expect(focusedToastId()).toBeUndefined();
  });

  it.each([
    ['Caps Lock', { key: 'T' }],
    ['macOS, where Option+T types a dagger', { key: '†' }],
    ['a Cyrillic layout', { key: 'е' }],
  ])('works with %s', async (_label, init) => {
    const toast = await freshToast();
    const id = toast('hello', { duration: 0 });

    pressAltT(init);

    expect(focusedToastId()).toBe(id);
  });
});

describe('restoring focus', () => {
  it('returns focus to where the user was after Alt+T then Escape', async () => {
    const toast = await freshToast();
    const button = addButton('page');
    button.focus();
    toast('hello', { duration: 0 });

    pressAltT();
    pressEscape();

    expect(document.activeElement).toBe(button);
  });

  it('returns focus to where the user was when they tabbed or clicked in without Alt+T', async () => {
    const toast = await freshToast();
    const button = addButton('page');
    button.focus();
    const id = toast('hello', { duration: 0 });

    closeButtonOf(id).focus();
    closeButtonOf(id).click();

    expect(document.activeElement).toBe(button);
  });

  it('still returns to the page after pressing Alt+T repeatedly', async () => {
    const toast = await freshToast();
    const button = addButton('page');
    button.focus();
    toast('hello', { duration: 0 });

    pressAltT();
    pressAltT();
    pressEscape();

    expect(document.activeElement).toBe(button);
  });

  it('walks through every open toast before going back to the page', async () => {
    const toast = await freshToast();
    const button = addButton('page');
    button.focus();
    const first = toast('first', { duration: 0 });
    toast('second', { duration: 0 });

    pressAltT();
    pressEscape();
    expect(focusedToastId()).toBe(first);

    pressEscape();
    expect(document.activeElement).toBe(button);
  });

  it('returns to the page after dismissAll', async () => {
    const toast = await freshToast();
    const button = addButton('page');
    button.focus();
    toast('first', { duration: 0 });
    toast('second', { duration: 0 });

    pressAltT();
    toast.dismissAll();

    expect(document.activeElement).toBe(button);
  });

  it('prefers the most recent page element over an older Alt+T origin', async () => {
    const toast = await freshToast();
    const older = addButton('older');
    const newer = addButton('newer');
    const id = toast('hello', { duration: 0 });

    older.focus();
    pressAltT();
    newer.focus(); // left the toast without dismissing it
    closeButtonOf(id).focus(); // came back without Alt+T
    pressEscape();

    expect(document.activeElement).toBe(newer);
  });

  it('falls back to an older Alt+T origin when the most recent one is gone', async () => {
    const toast = await freshToast();
    const older = addButton('older');
    const newer = addButton('newer');
    toast('hello', { duration: 0 });

    older.focus();
    pressAltT();
    newer.focus();
    pressAltT();
    newer.remove();
    pressEscape();

    expect(document.activeElement).toBe(older);
  });

  it('skips an element that is still in the DOM but can no longer take focus', async () => {
    const toast = await freshToast();
    const button = addButton('submit');
    button.focus();
    toast('Saving', { duration: 0 });

    pressAltT();
    button.disabled = true;
    pressEscape();

    expect(document.activeElement).toBe(document.body);
  });

  it('releases focus immediately when nothing on the page was ever focused', async () => {
    const toast = await freshToast();
    toast('hello', { duration: 0 });

    pressAltT();
    pressEscape();

    // Mid-fade: the toast is still in the DOM but must not hold focus.
    expect(document.querySelector('.kanpai--hide')).not.toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it('does not touch focus when the dismissed toast was not focused', async () => {
    const toast = await freshToast();
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    const blurSpy = vi.fn();
    input.addEventListener('blur', blurSpy);
    toast('hello', { duration: 1000 });

    vi.advanceTimersByTime(1300);

    expect(document.querySelector('.kanpai')).toBeNull();
    expect(document.activeElement).toBe(input);
    expect(blurSpy).not.toHaveBeenCalled();
  });

  it('moves focus to a remaining toast when the focused one is evicted by the cap', async () => {
    const toast = await freshToast();
    const ids = [1, 2, 3, 4, 5].map((n) => toast(`msg ${n}`, { duration: 0 }));
    closeButtonOf(ids[0]).focus();

    toast('msg 6', { duration: 0 });

    expect(focusedToastId()).toBe(ids[4]);
  });

  it('remembers the page focus target across an HMR reload', async () => {
    await freshToast();
    const button = addButton('page');
    button.focus();

    const reloaded = await loadToast();
    const id = reloaded('hello', { duration: 0 });
    closeButtonOf(id).focus();
    pressEscape();

    expect(document.activeElement).toBe(button);
  });
});

describe('focus and the auto-dismiss timer', () => {
  it('stays open while focused via Alt+T, then resumes once focus leaves', async () => {
    const toast = await freshToast();
    const button = addButton('page');
    toast('hello', { duration: 1000 });

    pressAltT();
    vi.advanceTimersByTime(10_000);
    expect(document.querySelector('.kanpai')).not.toBeNull();

    button.focus();
    vi.advanceTimersByTime(1300);
    expect(document.querySelector('.kanpai')).toBeNull();
  });

  it('stays paused when the pointer leaves but focus is still inside', async () => {
    const toast = await freshToast();
    const id = toast('hello', { duration: 1000 });
    const el = document.querySelector('.kanpai');

    pressAltT();
    el.dispatchEvent(new Event('mouseenter'));
    el.dispatchEvent(new Event('mouseleave'));
    vi.advanceTimersByTime(10_000);

    expect(focusedToastId()).toBe(id);
  });

  it('stays paused when focus leaves but the pointer is still over it', async () => {
    const toast = await freshToast();
    const button = addButton('page');
    toast('hello', { duration: 1000 });
    const el = document.querySelector('.kanpai');

    el.dispatchEvent(new Event('mouseenter'));
    pressAltT();
    button.focus();
    vi.advanceTimersByTime(10_000);
    expect(document.querySelector('.kanpai')).not.toBeNull();

    el.dispatchEvent(new Event('mouseleave'));
    vi.advanceTimersByTime(1300);
    expect(document.querySelector('.kanpai')).toBeNull();
  });
});

describe('reusing an id', () => {
  it('replaces the active toast instead of orphaning it', async () => {
    const toast = await freshToast();
    toast('Saving', { id: 'save', duration: 1000 });
    toast('Saved', { id: 'save', duration: 0 });

    const messages = [...document.querySelectorAll('.kanpai__message')].map((el) => el.textContent);
    expect(messages).toEqual(['Saved']);

    // The replaced toast's timer must not take the new one down with it.
    vi.advanceTimersByTime(10_000);
    expect(document.querySelectorAll('.kanpai')).toHaveLength(1);
  });
});
