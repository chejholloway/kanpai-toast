/* --------------------------------------------------------------
   a11y‑toast – plain JavaScript, ES‑module (default export)
   -------------------------------------------------------------- */

/** @typedef {'info'|'success'|'warning'|'error'} ToastVariant */
/** @typedef {'top-right'|'top-left'|'top-center'|'bottom-right'|'bottom-left'|'bottom-center'} ToastPosition */
/** @typedef {{variant?: ToastVariant, duration?: number, id?: string}} ToastOptions */

/**
 * @typedef {object} ActiveToast
 * @property {string}                id               
 * @property {HTMLElement}           element          
 * @property {ReturnType<typeof setTimeout>|null} timer 
 * @property {number}                totalDurationMs  
 * @property {number}                remainingMs      
 * @property {number|null}           startTimestamp   
 * @property {HTMLElement|null}      previouslyFocused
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

/** @type {HTMLElement|null} */
let politeLiveRegion = null;
/** @type {HTMLElement|null} */
let assertiveLiveRegion = null;
/** @type {ToastPosition} */
let toastPlacement = 'top-right';
/** @type {Map<string, ActiveToast>} */
const activeToasts = new Map();
let toastIdCounter = 0;

// tracking focus before jumping into a toast
/** @type {HTMLElement|null} */
let focusBeforeToastJump = null;

const prefersReducedMotion = () => 
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

const createLiveRegion = (liveType) => {
  const region = document.createElement('div');
  region.className = `a11y-toast-region a11y-toast-region--${liveType}`;
  region.setAttribute('aria-live', liveType);
  region.setAttribute('aria-atomic', 'false');
  region.setAttribute('aria-label', 'Notifications'); // WCAG: Identifiable landmark
  region.setAttribute('data-position', toastPlacement);
  document.body.appendChild(region);
  return region;
};

const ensureLiveRegions = () => {
  politeLiveRegion ??= createLiveRegion('polite');
  assertiveLiveRegion ??= createLiveRegion('assertive');
};

const configureToastPlacement = (options) => {
  toastPlacement = options?.position ?? toastPlacement;
  [politeLiveRegion, assertiveLiveRegion]
    .filter(Boolean)
    .forEach(region => region.setAttribute('data-position', toastPlacement));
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
  toastRecord.remainingMs -= Date.now() - (toastRecord.startTimestamp ?? 0);
};

const resumeToastTimer = (toastRecord) => {
  if (toastRecord.totalDurationMs <= 0 || toastRecord.timer || !activeToasts.has(toastRecord.id)) return;
  scheduleToastDismissal(toastRecord);
};

const dismissToast = (toastId) => {
  const toastRecord = activeToasts.get(toastId);
  if (!toastRecord) return;

  if (toastRecord.timer) clearTimeout(toastRecord.timer);
  activeToasts.delete(toastId);

  // Focus restoration: if focus is currently within the dying toast,
  // we must move it somewhere logical so it doesn't fall back to <body>
  const isFocusedInside = toastRecord.element.contains(document.activeElement);
  if (isFocusedInside) {
    const nextToast = [...activeToasts.values()].at(-1);
    if (nextToast) {
      // Focus the next available toast's close button
      nextToast.element.querySelector('.a11y-toast__close')?.focus();
    } else if (focusBeforeToastJump) {
      // Return focus to where we came from
      focusBeforeToastJump.focus();
      focusBeforeToastJump = null;
    }
  }

  if (prefersReducedMotion()) {
    toastRecord.element.remove();
    return;
  }

  toastRecord.element.classList.add('a11y-toast--hide');
  const cleanup = () => toastRecord.element.remove();
  toastRecord.element.addEventListener('transitionend', cleanup, { once: true });
  setTimeout(cleanup, EXIT_ANIMATION_DURATION_MS + 100);
};

const dismissAllToasts = () => [...activeToasts.keys()].forEach(dismissToast);

// Global hotkey to jump to toasts (Alt+T)
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.key.toLowerCase() === 't') {
      const latestToast = [...activeToasts.values()].at(-1);
      if (latestToast) {
        e.preventDefault(); // prevent default browser behavior for Alt+T
        focusBeforeToastJump = document.activeElement;
        latestToast.element.querySelector('.a11y-toast__close')?.focus();
      }
    }
  });
}

const toast = (toastMessage, toastOptions = {}) => {
  ensureLiveRegions();

  const { variant = 'info', duration = DEFAULT_AUTO_DISMISS_DURATION_MS, id = `toast-${++toastIdCounter}` } = toastOptions;
  const ariaRole = TOAST_VARIANT_TO_ROLE[variant];
  const targetRegion = ariaRole === 'alert' ? assertiveLiveRegion : politeLiveRegion;

  if (activeToasts.size >= MAX_SIMULTANEOUS_TOASTS) {
    const oldestToastId = [...activeToasts.keys()].at(0);
    if (oldestToastId) dismissToast(oldestToastId);
  }

  const toastElement = document.createElement('div');
  toastElement.className = `a11y-toast a11y-toast--${variant}`;
  toastElement.setAttribute('role', ariaRole);
  toastElement.dataset.toastId = id;

  const messageSpan = document.createElement('span');
  messageSpan.className = 'a11y-toast__message';
  messageSpan.textContent = toastMessage;

  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'a11y-toast__close';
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
    totalDurationMs: duration,
    remainingMs: duration,
    startTimestamp: null,
    previouslyFocused: document.activeElement
  };
  
  activeToasts.set(id, toastRecord);
  scheduleToastDismissal(toastRecord);

  toastElement.addEventListener('mouseenter', () => pauseToastTimer(toastRecord));
  toastElement.addEventListener('mouseleave', () => resumeToastTimer(toastRecord));
  toastElement.addEventListener('focusin',   () => pauseToastTimer(toastRecord));
  toastElement.addEventListener('focusout',  () => resumeToastTimer(toastRecord));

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
