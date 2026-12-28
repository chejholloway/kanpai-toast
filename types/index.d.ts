export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export type ToastPosition =
  | 'top-right'
  | 'top-left'
  | 'top-center'
  | 'bottom-right'
  | 'bottom-left'
  | 'bottom-center';

export interface ToastOptions {
  /** Defaults to `'info'`. */
  variant?: ToastVariant;
  /** Milliseconds before auto-dismiss. Defaults to 5000; `0` stays until dismissed. */
  duration?: number;
  /** Auto-generated if omitted. Reusing the id of an active toast replaces it. */
  id?: string;
}

type VariantOptions = Omit<ToastOptions, 'variant'>;

declare const toast: {
  /** Shows a toast and returns its id (an empty string outside the browser). */
  (message: string, options?: ToastOptions): string;
  success(message: string, options?: VariantOptions): string;
  error(message: string, options?: VariantOptions): string;
  warning(message: string, options?: VariantOptions): string;
  info(message: string, options?: VariantOptions): string;
  dismiss(id: string): void;
  dismissAll(): void;
  configure(options?: { position?: ToastPosition }): void;
};

export default toast;
