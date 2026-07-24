# a11y-toast

Toast notifications that get announced to screen readers, work from the keyboard, and don't leak timers. No framework, no dependencies.

I built this after watching yet another "accessible" toast library fall apart the moment you touch it with a keyboard. Most toast components on npm are a div with an opacity transition and a prayer. This one isn't.

## Install

```
npm install a11y-toast
```

```js
import toast from 'a11y-toast';
import 'a11y-toast/toast.css';

toast.success('Changes saved.');
toast.error('Could not save changes. Try again.');
toast('Custom message', { variant: 'info', duration: 8000 });
```

Written in plain JavaScript with JSDoc annotations. The build spits out TypeScript definitions (`.d.ts`) for autocomplete, but you don't need a TypeScript toolchain to use it.

## API

```
toast(message: string, options?: ToastOptions): string   // returns toast id
toast.success(message, options?)
toast.error(message, options?)
toast.warning(message, options?)
toast.info(message, options?)
toast.dismiss(id: string): void
toast.dismissAll(): void
toast.configure({ position }): void
```

**ToastOptions:**

| Option | Default | Notes |
|---|---|---|
| variant | `'info'` | `info` \| `success` \| `warning` \| `error` |
| duration | `5000` | ms. `0` = stays until dismissed |
| id | auto-generated | supply your own if you need to reference it later |

`configure({ position })` accepts `top-right` \| `top-left` \| `top-center` \| `bottom-right` \| `bottom-left` \| `bottom-center`.

## Why this isn't just a div with `opacity: 0`

**Two live regions, not one.** `info`/`success` go into a polite region (`role="status"`); `warning`/`error` go into a separate assertive region (`role="alert"`). One region for everything means you're either interrupting people constantly or getting ignored. Screen readers announce `alert` immediately and `status` whenever the user's idle — that split isn't cosmetic, it changes what actually gets heard.

**`aria-atomic="false"`.** Set it to `true` and every new toast makes the screen reader re-read the entire region, old toasts included. `false` means each one announces once, on arrival, and shuts up after that.

**Auto-dismiss pauses on hover *and* focus.** Most implementations only listen for `mouseenter`. A keyboard or screen-reader user tabbing onto the close button never fires that event, so the toast can vanish mid-navigation. This version pauses on `focusin`/`focusout` too, and actually tracks remaining time instead of resetting the full duration every time you hover.

**Escape dismisses the focused toast.** This is table stakes for anything that acts like a notification. No excuse to skip it.

**`prefers-reduced-motion` is respected.** Instant removal for people who asked for it, not a fade they didn't.

**Capped at 5 visible toasts.** Fire 20 in a loop — a bad retry handler, a careless bulk action — and most libraries just stack them forever off-screen, quietly racking up live, orphaned timers. This one evicts the oldest first instead of pretending the problem doesn't exist.

**Timers actually get cleared.** `dismiss()` clears the pending `setTimeout` before the element goes away, and the `transitionend` cleanup has a fallback timer for when `transitionend` never fires — an ancestor going `display: none` mid-transition will silently kill toasts forever otherwise.

**No zombie timers from a dismiss-during-hover race.** Dismiss a toast via the close button while the pointer's still over it, and the eventual `mouseleave` used to call `resume()` and schedule a dismiss timer for a toast that no longer exists. `resume()` now checks the toast's still active before it reschedules anything.

**Global keyboard shortcut.** `Alt+T` jumps focus straight to the most recent toast, so keyboard users don't have to hunt for it before it expires.

**Focus restoration that isn't an afterthought.** Dismiss a focused toast — Escape, close button, whatever — and focus falls to the next available toast or back to whatever was focused before. It doesn't get abandoned to `<body>`.

**High contrast mode works.** Transparent borders keep toasts visible under Windows High Contrast / forced colors.

## What's intentionally out of scope

- **No rich HTML in the message** — `textContent` only. Toasts aren't the place for interactive content beyond a dismiss button; if you need actions, build a different component.
- **No stacking animation choreography.** You get `.a11y-toast--hide` and transitions — bring your own motion library if you want more.
- **No framework wrapper.** It's plain DOM. Drops into React/Vue/Svelte behind a thin wrapper around `toast()`. Wasn't going to ship React as a peer dependency for something this small. Open to adding wrappers if people actually want them.

## Development

```
npm install
npm run test      # vitest + jsdom, 20 cases covering timing/a11y/eviction
npm run build     # bundle to dist/ (esm + cjs + .d.ts)
npm run serve     # local server at http://localhost:8080, opens demo.html
```

Tests cover: live-region routing by variant, auto-dismiss timing and custom durations, persistent (`duration: 0`) toasts, pause/resume on hover and keyboard focus, the dismiss-during-hover race above, Escape-to-dismiss, close-button behavior, the 5-toast eviction cap, `dismissAll`, reduced-motion's instant removal, and `configure()`.

## License

MIT
