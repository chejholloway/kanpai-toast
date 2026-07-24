import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/**
 * The module holds mutable top-level state (the two regions, the active
 * map, the id counter). Reset the module registry and the DOM before every
 * test so tests can't see each other's toasts.
 */
async function freshToast() {
  vi.resetModules();
  document.body.innerHTML = '';
  const mod = await import('./index.js');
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

    const el = document.querySelector('.a11y-toast');
    expect(el).not.toBeNull();
    expect(el.textContent).toContain('Saved as draft.');
    expect(el.className).toContain('a11y-toast--info');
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

    const politeRegion = document.querySelector('.a11y-toast-region--polite');
    expect(politeRegion.querySelectorAll('.a11y-toast')).toHaveLength(2);
    politeRegion.querySelectorAll('.a11y-toast').forEach((el) => {
      expect(el.getAttribute('role')).toBe('status');
    });
  });

  it('puts warning and error in the assertive/alert region', async () => {
    const toast = await freshToast();
    toast.warning('warning msg');
    toast.error('error msg');

    const assertiveRegion = document.querySelector('.a11y-toast-region--assertive');
    expect(assertiveRegion.querySelectorAll('.a11y-toast')).toHaveLength(2);
    assertiveRegion.querySelectorAll('.a11y-toast').forEach((el) => {
      expect(el.getAttribute('role')).toBe('alert');
    });
  });

  it('creates both regions as aria-atomic="false"', async () => {
    const toast = await freshToast();
    toast('hello');
    document.querySelectorAll('.a11y-toast-region').forEach((r) => {
      expect(r.getAttribute('aria-atomic')).toBe('false');
    });
  });
});

describe('auto-dismiss timing', () => {
  it('dismisses after the default 5000ms', async () => {
    const toast = await freshToast();
    toast('bye soon');
    expect(document.querySelector('.a11y-toast')).not.toBeNull();

    vi.advanceTimersByTime(5000); // fires the dismiss timer, adds --hide
    vi.advanceTimersByTime(300); // fallback cleanup removes the element
    expect(document.querySelector('.a11y-toast')).toBeNull();
  });

  it('respects a custom duration', async () => {
    const toast = await freshToast();
    toast('quick one', { duration: 1000 });

    vi.advanceTimersByTime(999);
    expect(document.querySelector('.a11y-toast')).not.toBeNull();

    vi.advanceTimersByTime(1 + 300);
    expect(document.querySelector('.a11y-toast')).toBeNull();
  });

  it('never auto-dismisses when duration is 0', async () => {
    const toast = await freshToast();
    toast('sticky', { duration: 0 });

    vi.advanceTimersByTime(60_000);
    expect(document.querySelector('.a11y-toast')).not.toBeNull();
  });
});

describe('pause on hover and focus', () => {
  it('pauses the countdown on mouseenter and resumes the remaining time on mouseleave', async () => {
    const toast = await freshToast();
    toast('hover me', { duration: 2000 });
    const el = document.querySelector('.a11y-toast');

    vi.advanceTimersByTime(1500); // 500ms of budget left
    el.dispatchEvent(new Event('mouseenter'));

    vi.advanceTimersByTime(10_000); // paused: shouldn't matter how long we wait
    expect(document.querySelector('.a11y-toast')).not.toBeNull();

    el.dispatchEvent(new Event('mouseleave'));
    vi.advanceTimersByTime(499);
    expect(document.querySelector('.a11y-toast')).not.toBeNull();

    vi.advanceTimersByTime(1 + 300);
    expect(document.querySelector('.a11y-toast')).toBeNull();
  });

  it('pauses on focusin and resumes on focusout (keyboard users)', async () => {
    const toast = await freshToast();
    toast('focus me', { duration: 2000 });
    const el = document.querySelector('.a11y-toast');

    vi.advanceTimersByTime(1800); // 200ms left
    el.dispatchEvent(new Event('focusin', { bubbles: true }));

    vi.advanceTimersByTime(10_000);
    expect(document.querySelector('.a11y-toast')).not.toBeNull();

    el.dispatchEvent(new Event('focusout', { bubbles: true }));
    vi.advanceTimersByTime(199);
    expect(document.querySelector('.a11y-toast')).not.toBeNull();

    vi.advanceTimersByTime(1 + 300);
    expect(document.querySelector('.a11y-toast')).toBeNull();
  });

  it('does not resurrect a timer if the toast was dismissed while paused', async () => {
    const toast = await freshToast();
    const id = toast('dismiss mid-hover', { duration: 2000 });
    const el = document.querySelector('.a11y-toast');

    el.dispatchEvent(new Event('mouseenter')); // pause
    toast.dismiss(id); // dismissed by other means while "hovered"

    expect(() => el.dispatchEvent(new Event('mouseleave'))).not.toThrow();

    // no zombie timer should fire and no error should surface later
    vi.advanceTimersByTime(10_000);
    expect(document.querySelector('.a11y-toast')).toBeNull();
  });
});

describe('escape key', () => {
  it('dismisses the toast on Escape', async () => {
    const toast = await freshToast();
    toast('press escape', { duration: 0 });
    const el = document.querySelector('.a11y-toast');

    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    vi.advanceTimersByTime(300);
    expect(document.querySelector('.a11y-toast')).toBeNull();
  });
});

describe('close button', () => {
  it('dismisses the toast on click and is labeled for screen readers', async () => {
    const toast = await freshToast();
    toast('closable', { duration: 0 });
    const btn = document.querySelector('.a11y-toast__close');

    expect(btn.getAttribute('aria-label')).toBe('Dismiss notification');
    btn.dispatchEvent(new Event('click', { bubbles: true }));
    vi.advanceTimersByTime(300);
    expect(document.querySelector('.a11y-toast')).toBeNull();
  });
});

describe('max visible cap', () => {
  it('evicts the oldest toast once more than 5 are active', async () => {
    const toast = await freshToast();
    for (let i = 1; i <= 6; i++) {
      toast(`msg ${i}`, { duration: 0 });
    }
    vi.advanceTimersByTime(300); // let the eviction's exit animation clear

    const messages = Array.from(document.querySelectorAll('.a11y-toast__message')).map(
      (el) => el.textContent
    );
    expect(messages).toHaveLength(5);
    expect(messages).not.toContain('msg 1'); // oldest evicted
    expect(messages).toContain('msg 6');
  });
});

describe('dismissAll', () => {
  it('clears every active toast', async () => {
    const toast = await freshToast();
    toast('one', { duration: 0 });
    toast('two', { duration: 0 });
    toast.dismissAll();
    vi.advanceTimersByTime(300);
    expect(document.querySelectorAll('.a11y-toast')).toHaveLength(0);
  });
});

describe('reduced motion', () => {
  it('removes the toast immediately, skipping the fade transition', async () => {
    setReducedMotion(true);
    const toast = await freshToast();
    const id = toast('gone fast', { duration: 0 });

    toast.dismiss(id);
    // no timer advance needed — reduced motion skips the animation entirely
    expect(document.querySelector('.a11y-toast')).toBeNull();
  });
});

describe('configure()', () => {
  it('sets data-position on both regions', async () => {
    const toast = await freshToast();
    toast('trigger region creation');
    toast.configure({ position: 'bottom-left' });

    document.querySelectorAll('.a11y-toast-region').forEach((r) => {
      expect(r.getAttribute('data-position')).toBe('bottom-left');
    });
  });

  it('applies the configured position to regions created afterward', async () => {
    const toast = await freshToast();
    toast.configure({ position: 'top-center' });
    toast('first toast creates the regions');

    document.querySelectorAll('.a11y-toast-region').forEach((r) => {
      expect(r.getAttribute('data-position')).toBe('top-center');
    });
  });

  it('ignores calls with no position', async () => {
    const toast = await freshToast();
    toast('hi');
    const before = document
      .querySelector('.a11y-toast-region')
      .getAttribute('data-position');

    toast.configure({});
    toast.configure();

    const after = document
      .querySelector('.a11y-toast-region')
      .getAttribute('data-position');
    expect(after).toBe(before);
  });
});
