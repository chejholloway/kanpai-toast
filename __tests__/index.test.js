import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * The module holds mutable top-level state (the two regions, the active
 * map, the id counter). Reset the module registry and the DOM before every
 * test so tests can't see each other's toasts.
 */
async function freshToast() {
  vi.resetModules();
  document.body.innerHTML = '';
  const mod = await import('../src/index.js');
  return mod.default;
}

function setReducedMotion(matches) {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

beforeEach(() => {
  vi.useFakeTimers();
  setReducedMotion(false);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('toast()', () => {
  it('renders the message and defaults to the info variant', async () => {
    const toast = await freshToast();
    toast('Saved as draft.');

    const el = document.querySelector('.kanpai');
    expect(el).not.toBeNull();
    expect(el.textContent).toContain('Saved as draft.');
    expect(el.className).toContain('kanpai--info');
  });

  it('returns a usable id', async () => {
    const toast = await freshToast();
    const id = toast('hello');
    expect(document.querySelector(`[data-toast-id="${id}"]`)).not.toBeNull();
  });

  it('respects a caller-supplied id instead of generating one', async () => {
    const toast = await freshToast();
    toast('hello', { id: 'my-id' });
    expect(document.querySelector('[data-toast-id="my-id"]')).not.toBeNull();
  });
});

describe('live region routing', () => {
  it('puts info and success in the polite/status region', async () => {
    const toast = await freshToast();
    toast.info('info msg');
    toast.success('success msg');

    const politeRegion = document.querySelector('.kanpai-region--polite');
    expect(politeRegion.querySelectorAll('.kanpai')).toHaveLength(2);
    politeRegion.querySelectorAll('.kanpai').forEach((el) => {
      expect(el.getAttribute('role')).toBe('status');
    });
  });

  it('puts warning and error in the assertive/alert region', async () => {
    const toast = await freshToast();
    toast.warning('warning msg');
    toast.error('error msg');

    const assertiveRegion = document.querySelector('.kanpai-region--assertive');
    expect(assertiveRegion.querySelectorAll('.kanpai')).toHaveLength(2);
    assertiveRegion.querySelectorAll('.kanpai').forEach((el) => {
      expect(el.getAttribute('role')).toBe('alert');
    });
  });

  it('creates both regions as aria-atomic="false"', async () => {
    const toast = await freshToast();
    toast('hello');
    document.querySelectorAll('.kanpai-region').forEach((r) => {
      expect(r.getAttribute('aria-atomic')).toBe('false');
    });
  });
});

describe('auto-dismiss timing', () => {
  it('dismisses after the default 5000ms', async () => {
    const toast = await freshToast();
    toast('bye soon');
    expect(document.querySelector('.kanpai')).not.toBeNull();

    vi.advanceTimersByTime(5000); // fires the dismiss timer, adds --hide
    vi.advanceTimersByTime(300); // fallback cleanup removes the element
    expect(document.querySelector('.kanpai')).toBeNull();
  });

  it('respects a custom duration', async () => {
    const toast = await freshToast();
    toast('quick one', { duration: 1000 });

    vi.advanceTimersByTime(999);
    expect(document.querySelector('.kanpai')).not.toBeNull();

    vi.advanceTimersByTime(1 + 300);
    expect(document.querySelector('.kanpai')).toBeNull();
  });

  it('never auto-dismisses when duration is 0', async () => {
    const toast = await freshToast();
    toast('sticky', { duration: 0 });

    vi.advanceTimersByTime(60_000);
    expect(document.querySelector('.kanpai')).not.toBeNull();
  });
});

describe('pause on hover and focus', () => {
  it('pauses the countdown on mouseenter and resumes the remaining time on mouseleave', async () => {
    const toast = await freshToast();
    toast('hover me', { duration: 2000 });
    const el = document.querySelector('.kanpai');

    vi.advanceTimersByTime(1500); // 500ms of budget left
    el.dispatchEvent(new Event('mouseenter'));

    vi.advanceTimersByTime(10_000); // paused: shouldn't matter how long we wait
    expect(document.querySelector('.kanpai')).not.toBeNull();

    el.dispatchEvent(new Event('mouseleave'));
    vi.advanceTimersByTime(499);
    expect(document.querySelector('.kanpai')).not.toBeNull();

    vi.advanceTimersByTime(1 + 300);
    expect(document.querySelector('.kanpai')).toBeNull();
  });

  it('pauses on focusin and resumes on focusout (keyboard users)', async () => {
    const toast = await freshToast();
    toast('focus me', { duration: 2000 });
    const el = document.querySelector('.kanpai');

    vi.advanceTimersByTime(1800); // 200ms left
    el.dispatchEvent(new Event('focusin', { bubbles: true }));

    vi.advanceTimersByTime(10_000);
    expect(document.querySelector('.kanpai')).not.toBeNull();

    el.dispatchEvent(new Event('focusout', { bubbles: true }));
    vi.advanceTimersByTime(199);
    expect(document.querySelector('.kanpai')).not.toBeNull();

    vi.advanceTimersByTime(1 + 300);
    expect(document.querySelector('.kanpai')).toBeNull();
  });

  it('does not resurrect a timer if the toast was dismissed while paused', async () => {
    const toast = await freshToast();
    const id = toast('dismiss mid-hover', { duration: 2000 });
    const el = document.querySelector('.kanpai');

    el.dispatchEvent(new Event('mouseenter')); // pause
    toast.dismiss(id); // dismissed by other means while "hovered"

    expect(() => el.dispatchEvent(new Event('mouseleave'))).not.toThrow();

    // no zombie timer should fire and no error should surface later
    vi.advanceTimersByTime(10_000);
    expect(document.querySelector('.kanpai')).toBeNull();
  });
});

describe('escape key', () => {
  it('dismisses the toast on Escape', async () => {
    const toast = await freshToast();
    toast('press escape', { duration: 0 });
    const el = document.querySelector('.kanpai');

    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    vi.advanceTimersByTime(300);
    expect(document.querySelector('.kanpai')).toBeNull();
  });
});

describe('close button', () => {
  it('dismisses the toast on click and is labeled for screen readers', async () => {
    const toast = await freshToast();
    toast('closable', { duration: 0 });
    const btn = document.querySelector('.kanpai__close');

    expect(btn.getAttribute('aria-label')).toBe('Dismiss notification');
    btn.dispatchEvent(new Event('click', { bubbles: true }));
    vi.advanceTimersByTime(300);
    expect(document.querySelector('.kanpai')).toBeNull();
  });
});

describe('max visible cap', () => {
  it('evicts the oldest toast once more than 5 are active', async () => {
    const toast = await freshToast();
    for (let i = 1; i <= 6; i++) {
      toast(`msg ${i}`, { duration: 0 });
    }
    // eviction is immediate (no exit animation), so no timer advance is
    // actually required here anymore, but it's harmless to keep.
    vi.advanceTimersByTime(300);

    const messages = Array.from(document.querySelectorAll('.kanpai__message')).map(
      (el) => el.textContent
    );
    expect(messages).toHaveLength(5);
    expect(messages).not.toContain('msg 1'); // oldest evicted
    expect(messages).toContain('msg 6');
  });

  it('removes the evicted toast immediately, without waiting for the exit transition', async () => {
    const toast = await freshToast();
    // Default (non-zero) duration on purpose — this is the path where the
    // animated dismiss would normally apply. Eviction should bypass it.
    for (let i = 1; i <= 5; i++) {
      toast(`msg ${i}`);
    }
    expect(document.querySelectorAll('.kanpai')).toHaveLength(5);

    toast('msg 6'); // forces eviction of msg 1

    // No timer advance at all. If eviction went through the normal animated
    // path, msg 1 would still be sitting in the DOM mid-fade at this exact
    // tick, and the count below would be 6, not 5.
    const messages = Array.from(document.querySelectorAll('.kanpai__message')).map(
      (el) => el.textContent
    );
    expect(messages).toHaveLength(5);
    expect(messages).not.toContain('msg 1');
  });
});

describe('dismissAll', () => {
  it('clears every active toast', async () => {
    const toast = await freshToast();
    toast('one', { duration: 0 });
    toast('two', { duration: 0 });
    toast.dismissAll();
    vi.advanceTimersByTime(300);
    expect(document.querySelectorAll('.kanpai')).toHaveLength(0);
  });
});

describe('reduced motion', () => {
  it('removes the toast immediately, skipping the fade transition', async () => {
    setReducedMotion(true);
    const toast = await freshToast();
    const id = toast('gone fast', { duration: 0 });

    toast.dismiss(id);
    // no timer advance needed — reduced motion skips the animation entirely
    expect(document.querySelector('.kanpai')).toBeNull();
  });
});

describe('focus restoration', () => {
  it('skips a stale (disconnected) focus-stack entry instead of losing focus entirely', async () => {
    const toast = await freshToast();

    const priorButton = document.createElement('button');
    priorButton.textContent = 'prior';
    document.body.appendChild(priorButton);
    priorButton.focus();

    const id = toast('only toast', { duration: 0 });

    // Alt+T pushes priorButton onto the focus stack and moves focus into
    // the toast's close button.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', altKey: true }));
    expect(document.activeElement.closest('.kanpai')).not.toBeNull();

    // priorButton gets torn down elsewhere in the app before the toast
    // closes — the stack now holds a reference to a detached node.
    priorButton.remove();

    expect(() => toast.dismiss(id)).not.toThrow();

    // The stale entry gets skipped instead of eating the restore attempt.
    // With nothing valid left on the stack, focus lands on the documented
    // fallback (body) rather than staying stuck on a node that's about to
    // be removed from the DOM.
    expect(document.activeElement).toBe(document.body);
  });

  it('falls back to the next active toast instead of the focus stack when one is still open', async () => {
    const toast = await freshToast();

    const idOne = toast('first', { duration: 0 });
    const idTwo = toast('second', { duration: 0 });
    const toasts = document.querySelectorAll('.kanpai__close');
    toasts[1].focus(); // focus is inside the second (most recent) toast

    expect(() => toast.dismiss(idTwo)).not.toThrow();

    // idOne's close button should pick up focus — no need to touch the
    // stack at all when another toast is still around to receive it.
    expect(document.activeElement.closest('.kanpai')?.dataset.toastId).toBe(idOne);
  });
});

describe('HMR safety', () => {
  it('does not leave duplicate global Alt+T listeners after a module reload', async () => {
    document.body.innerHTML = '';
    vi.resetModules();
    const toastA = (await import('../src/index.js')).default;
    toastA('first instance toast', { duration: 0 });

    // Simulate an HMR reload: the module is re-evaluated but the page
    // (and window) is not torn down. This is exactly the scenario the
    // dedup guard exists for — regions and listeners both persist unless
    // explicitly handed off to the new module instance.
    vi.resetModules();
    const toastB = (await import('../src/index.js')).default;
    toastB('second instance toast', { duration: 0 });

    const focusSpy = vi.fn();
    document.querySelectorAll('.kanpai__close').forEach((btn) => {
      btn.addEventListener('focus', focusSpy);
    });

    // A single Alt+T should trigger exactly one handler. If instance A's
    // listener were still attached, this would fire twice — once per
    // module's stale/live copy of the handler.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', altKey: true }));

    expect(focusSpy).toHaveBeenCalledTimes(1);
  });

  it('reuses existing live regions across a reload instead of creating duplicates', async () => {
    document.body.innerHTML = '';
    vi.resetModules();
    const toastA = (await import('../src/index.js')).default;
    toastA('from instance A', { duration: 0 });

    vi.resetModules();
    const toastB = (await import('../src/index.js')).default;
    toastB('from instance B', { duration: 0 });

    // Both regions are always created up front regardless of variant, so
    // the assertive one exists too — the point here is "exactly one of
    // each," not zero of the unused one.
    expect(document.querySelectorAll('.kanpai-region--polite')).toHaveLength(1);
    expect(document.querySelectorAll('.kanpai-region--assertive')).toHaveLength(1);
    expect(document.querySelectorAll('.kanpai')).toHaveLength(2);
  });
});

describe('configure()', () => {
  it('sets data-position on the wrapper', async () => {
    const toast = await freshToast();
    toast('trigger region creation');
    toast.configure({ position: 'bottom-left' });

    expect(document.querySelector('.kanpai-stack').getAttribute('data-position')).toBe(
      'bottom-left'
    );
  });

  it('applies the configured position to the wrapper created afterward', async () => {
    const toast = await freshToast();
    toast.configure({ position: 'top-center' });
    toast('first toast creates the wrapper');

    expect(document.querySelector('.kanpai-stack').getAttribute('data-position')).toBe(
      'top-center'
    );
  });

  it('ignores calls with no position', async () => {
    const toast = await freshToast();
    toast('hi');
    const before = document.querySelector('.kanpai-stack').getAttribute('data-position');

    toast.configure({});
    toast.configure();

    const after = document.querySelector('.kanpai-stack').getAttribute('data-position');
    expect(after).toBe(before);
  });
});

describe('region layout', () => {
  it('nests both live regions inside one shared wrapper instead of two independently-anchored boxes', async () => {
    const toast = await freshToast();
    toast.info('info one');
    toast.warning('warn one');

    const wrapper = document.querySelector('.kanpai-stack');
    expect(wrapper).not.toBeNull();

    const politeRegion = wrapper.querySelector('.kanpai-region--polite');
    const assertiveRegion = wrapper.querySelector('.kanpai-region--assertive');

    // Both regions are children of the one positioned wrapper — this is
    // what prevents them from each anchoring to the same corner and
    // visually colliding when both have toasts at once.
    expect(politeRegion.parentElement).toBe(wrapper);
    expect(assertiveRegion.parentElement).toBe(wrapper);

    // Only the wrapper carries the position data — the regions themselves
    // are no longer independently positioned.
    expect(wrapper.hasAttribute('data-position')).toBe(true);
    expect(politeRegion.hasAttribute('data-position')).toBe(false);
    expect(assertiveRegion.hasAttribute('data-position')).toBe(false);
  });

  it('creates exactly one wrapper even when both variants are used across multiple calls', async () => {
    const toast = await freshToast();
    toast.info('one');
    toast.error('two');
    toast.success('three');

    expect(document.querySelectorAll('.kanpai-stack')).toHaveLength(1);
  });
});
