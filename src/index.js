/* --------------------------------------------------------------
   kanpai – plain JavaScript, ES-module (default export)
   Accessible toast notifications
   -------------------------------------------------------------- */

/** @typedef {'info'|'success'|'warning'|'error'} ToastVariant */
/** @typedef {'top-right'|'top-left'|'top-center'|'bottom-right'|'bottom-left'|'bottom-center'} ToastPosition */
/** @typedef {{variant?: ToastVariant, duration?: number, id?: string}} ToastOptions */

/**
 * @typedef {object} ActiveToast
 * @property {string}                id
 * @property {HTMLElement}           element
 * @property {ReturnType<typeof setTimeout>|null} timer
 * @property {ReturnType<typeof setTimeout>|null} cleanupTimer
 * @property {number}                totalDurationMs
 * @property {number}                remainingMs
 * @property {number|null}           startTimestamp
 * @property {boolean}               isHovered
 * @property {boolean}               isFocused
 */

const TOAST_VARIANT_TO_ROLE = {
  info:    'status',
  success: 'status',
  warning: 'alert',
  error:   'alert',
};

const DEFAULT_AUTO_DISMISS_DURATION_MS = 5000;
const MAX_SIMULTANEOUS_TOASTS = 5;
const EXIT_ANIMATION_DURATION_MS = 200;
const MAX_FOCUS_STACK_SIZE = 20;
const GLOBAL_LISTENERS_KEY = '__kanpaiGlobalListeners__';

/** @type {HTMLElement|null} */
let stackWrapper = null;
/** @type {HTMLElement|null} */
let politeLiveRegion = null;
/** @type {HTMLElement|null} */
let assertiveLiveRegion = null;
/** @type {ToastPosition} */
let toastPlacement = 'top-right';
/** @type {Map<string, ActiveToast>} */
const activeToasts = new Map();
let toastIdCounter = 0;

// Focus tracking for keyboard users jumping into toasts (Alt+T)
/** @type {HTMLElement[]} */
let focusStack = [];
/** @type {HTMLElement|null} */
let initialFocusReference = null;

const prefersReducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

const isInsideToast = (el) => el instanceof Element && !!el.closest('.kanpai');

// macOS types a dagger for Option+T, and non-Latin layouts report their own
// letter, so e.key alone misses both. The physical-key fallback is limited to
// non-Latin letters so Dvorak's Alt+Y (on the physical T key) isn't hijacked.
// Ctrl is excluded because Windows reports AltGr as Ctrl+Alt.
const isFocusToastShortcut = (e) => {
  if (!e.altKey || e.ctrlKey || e.metaKey) return false;
  const key = e.key.toLowerCase();
  return key === 't' || key === '†' || (e.code === 'KeyT' && !/^[a-z]$/.test(key));
};

const createStackWrapper = () => {
  const wrapper = document.createElement('div');
  wrapper.className = 'kanpai-stack';
  wrapper.setAttribute('data-position', toastPlacement);
  document.body.appendChild(wrapper);
  return wrapper;
};

const createLiveRegion = (liveType) => {
  const region = document.createElement('div');
  region.className = `kanpai-region kanpai-region--${liveType}`;
  region.setAttribute('aria-live', liveType);
  region.setAttribute('aria-atomic', 'false');
  region.setAttribute('aria-label', 'Notifications');
  return region;
};

// Query existing elements before creating new ones (HMR-safe). Both live
// regions live inside one shared, actually-positioned wrapper — this is
// what stops them from independently anchoring to the same corner and
// visually colliding when both have content at once.
const ensureLiveRegions = () => {
  const existingWrapper = document.querySelector('.kanpai-stack');
  if (existingWrapper) {
    stackWrapper = existingWrapper;
    stackWrapper.setAttribute('data-position', toastPlacement);
  } else {
    stackWrapper = createStackWrapper();
  }

  const existingPolite = stackWrapper.querySelector('.kanpai-region--polite');
  if (existingPolite) {
    politeLiveRegion = existingPolite;
  } else {
    politeLiveRegion = createLiveRegion('polite');
    stackWrapper.appendChild(politeLiveRegion);
  }

  const existingAssertive = stackWrapper.querySelector('.kanpai-region--assertive');
  if (existingAssertive) {
    assertiveLiveRegion = existingAssertive;
  } else {
    assertiveLiveRegion = createLiveRegion('assertive');
    stackWrapper.appendChild(assertiveLiveRegion);
  }
};

const configureToastPlacement = (options) => {
  toastPlacement = options?.position ?? toastPlacement;
  if (stackWrapper) {
    stackWrapper.setAttribute('data-position', toastPlacement);
  }
};

const scheduleToastDismissal = (toastRecord) => {
  if (toastRecord.totalDurationMs <= 0) return;
  toastRecord.startTimestamp = Date.now();
  toastRecord.timer = setTimeout(() => dismissToast(toastRecord.id), toastRecord.remainingMs);
};

const pauseToastTimer = (toastRecord) => {
  if (!toastRecord.timer) return;

  clearTimeout(toastRecord.timer);
  toastRecord.timer = null;

  const elapsed = Date.now() - (toastRecord.startTimestamp ?? 0);
  toastRecord.remainingMs = Math.max(0, toastRecord.remainingMs - elapsed);
};

const resumeToastTimer = (toastRecord) => {
  if (toastRecord.totalDurationMs <= 0 || toastRecord.timer || !activeToasts.has(toastRecord.id)) return;
  // Either one alone keeps it paused: a passing mouse must not restart the
  // countdown on a toast the keyboard user is still inside.
  if (toastRecord.isHovered || toastRecord.isFocused) return;
  scheduleToastDismissal(toastRecord);
};

// Hand focus back to the page: the last place the user was, then older Alt+T
// origins. Candidates may be detached, disabled or hidden by now, so check
// that focus actually landed before stopping.
const restoreFocusToPage = () => {
  const candidates = [initialFocusReference, ...focusStack.reverse()];
  focusStack = [];

  for (const candidate of candidates) {
    // body.focus() is a silent no-op, so body never counts as a target.
    if (!candidate?.isConnected || candidate === document.body) continue;
    candidate.focus();
    if (document.activeElement === candidate) return;
  }

  // Nowhere to go. Blurring is what releases focus back to the document.
  document.activeElement?.blur();
};

/**
 * @param {string} toastId
 * @param {{ immediate?: boolean }} [opts] - immediate skips the exit animation.
 *   Used for cap eviction so the 5-toast limit is a hard guarantee, not
 *   "5, plus whatever's still mid-fade."
 */
const dismissToast = (toastId, opts = {}) => {
  const toastRecord = activeToasts.get(toastId);
  if (!toastRecord) return;

  if (toastRecord.timer) clearTimeout(toastRecord.timer);
  if (toastRecord.cleanupTimer) clearTimeout(toastRecord.cleanupTimer);
  activeToasts.delete(toastId);

  // If focus is inside the toast that's leaving, it can't stay there.
  const isFocusedInside = toastRecord.element.contains(document.activeElement);
  if (isFocusedInside) {
    const nextToast = [...activeToasts.values()].at(-1);
    if (nextToast) {
      nextToast.element.querySelector('.kanpai__close')?.focus();
    } else {
      restoreFocusToPage();
    }
  }

  if (prefersReducedMotion() || opts.immediate) {
    toastRecord.element.remove();
    return;
  }

  toastRecord.element.classList.add('kanpai--hide');

  const cleanup = () => {
    if (toastRecord.cleanupTimer) clearTimeout(toastRecord.cleanupTimer);
    toastRecord.element.remove();
  };

  toastRecord.element.addEventListener('transitionend', cleanup, { once: true });
  toastRecord.cleanupTimer = setTimeout(cleanup, EXIT_ANIMATION_DURATION_MS + 100);
};

const dismissAllToasts = () => [...activeToasts.keys()].forEach((id) => dismissToast(id));

// Global listeners, deduped across HMR reloads. Each reload swaps out the
// previous instance's listeners instead of stacking a new pair on top —
// otherwise Alt+T fires N handlers after N reloads, all pointing at a
// stale activeToasts Map.
if (typeof window !== 'undefined') {
  const previous = window[GLOBAL_LISTENERS_KEY];
  if (previous) {
    window.removeEventListener('focusin', previous.focusin);
    window.removeEventListener('keydown', previous.keydown);
  }

  initialFocusReference = previous?.initialFocusReference?.isConnected
    ? previous.initialFocusReference
    : document.body;

  const handleGlobalFocusIn = (e) => {
    if (!(e.target instanceof Element)) return;
    if (!isInsideToast(e.target)) {
      initialFocusReference = e.target;
    }
  };

  const handleGlobalKeydown = (e) => {
    if (!isFocusToastShortcut(e)) return;
    const latestToast = [...activeToasts.values()].at(-1);
    if (!latestToast) return;

    e.preventDefault();

    const current = document.activeElement;
    if (current && current !== document.body && !isInsideToast(current)) {
      focusStack.push(current);
      if (focusStack.length > MAX_FOCUS_STACK_SIZE) focusStack.shift();
    }
    latestToast.element.querySelector('.kanpai__close')?.focus();
  };

  window.addEventListener('focusin', handleGlobalFocusIn);
  window.addEventListener('keydown', handleGlobalKeydown);

  window[GLOBAL_LISTENERS_KEY] = {
    focusin: handleGlobalFocusIn,
    keydown: handleGlobalKeydown,
    // A getter, so the next instance reads the current value on reload
    // rather than whatever it was when this one loaded.
    get initialFocusReference() {
      return initialFocusReference;
    },
  };

  // Create the live regions up front. Screen readers tend to miss content
  // that arrives in the same tick as its region, which would swallow the
  // first toast. toast() still recreates them if the page removes them.
  if (document.body) {
    ensureLiveRegions();
  } else {
    document.addEventListener('DOMContentLoaded', ensureLiveRegions, { once: true });
  }
}

const toast = (toastMessage, toastOptions = {}) => {
  if (typeof document === 'undefined') {
    console.warn?.('[kanpai] toast() called outside a browser environment; ignoring.');
    return '';
  }

  ensureLiveRegions();

  const { variant = 'info', duration = DEFAULT_AUTO_DISMISS_DURATION_MS, id = `toast-${++toastIdCounter}` } = toastOptions;
  const ariaRole = TOAST_VARIANT_TO_ROLE[variant];
  const targetRegion = ariaRole === 'alert' ? assertiveLiveRegion : politeLiveRegion;

  // Reusing an active id replaces that toast. Without this the old element is
  // orphaned: undismissable, and its timer would dismiss the new one.
  dismissToast(id, { immediate: true });

  if (activeToasts.size >= MAX_SIMULTANEOUS_TOASTS) {
    const oldestToastId = [...activeToasts.keys()].at(0);
    if (oldestToastId) dismissToast(oldestToastId, { immediate: true });
  }

  const toastElement = document.createElement('div');
  toastElement.className = `kanpai kanpai--${variant}`;
  toastElement.setAttribute('role', ariaRole);
  toastElement.dataset.toastId = id;

  const messageSpan = document.createElement('span');
  messageSpan.className = 'kanpai__message';
  messageSpan.textContent = toastMessage;

  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'kanpai__close';
  closeButton.setAttribute('aria-label', 'Dismiss notification');
  closeButton.textContent = '\u00D7';
  closeButton.addEventListener('click', () => dismissToast(id));

  toastElement.append(messageSpan, closeButton);
  toastElement.addEventListener('keydown', e => {
    if (e.key === 'Escape') dismissToast(id);
  });

  targetRegion.appendChild(toastElement);

  const toastRecord = {
    id,
    element: toastElement,
    timer: null,
    cleanupTimer: null,
    totalDurationMs: duration,
    remainingMs: duration,
    startTimestamp: null,
    isHovered: false,
    isFocused: false,
  };

  activeToasts.set(id, toastRecord);
  scheduleToastDismissal(toastRecord);

  const holdWhile = (flag, startEvent, endEvent) => {
    toastElement.addEventListener(startEvent, () => {
      toastRecord[flag] = true;
      pauseToastTimer(toastRecord);
    });
    toastElement.addEventListener(endEvent, () => {
      toastRecord[flag] = false;
      resumeToastTimer(toastRecord);
    });
  };
  holdWhile('isHovered', 'mouseenter', 'mouseleave');
  holdWhile('isFocused', 'focusin', 'focusout');

  return id;
};

toast.success = (message, options = {}) => toast(message, { ...options, variant: 'success' });
toast.error   = (message, options = {}) => toast(message, { ...options, variant: 'error'   });
toast.warning = (message, options = {}) => toast(message, { ...options, variant: 'warning' });
toast.info    = (message, options = {}) => toast(message, { ...options, variant: 'info'    });

toast.dismiss    = dismissToast;
toast.dismissAll = dismissAllToasts;
toast.configure  = configureToastPlacement;

export default toast;
