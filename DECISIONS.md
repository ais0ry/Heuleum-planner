# Decisions

Choices made where the brief was open. Rule of thumb: faster to use, calmer to look at.

## Foundation

- **Logo source.** `assets/logo.png` was not in the repository, so the logo is redrawn as a vector
  (`assets/logo.svg`) from the brief: pill-shaped hot-pink H plus a separate dot, on black. All
  icons are generated from the SVG. Drop the original PNG into `assets/` and re-run `pnpm icons`
  to regenerate from it instead.
- **Packages are source-only.** Workspace packages export `src/index.ts` directly; Vite and Vitest
  compile them. No per-package build step, which keeps dev fast. `build` in a package = typecheck.
- **Korean dates.** chrono-node has no Korean locale, so `packages/core/src/parser/korean.ts`
  implements a small grammar (오늘/내일/모레/글피, N일 후, 다음주 X요일, M월 D일, 오전/오후/저녁 N시 M분/반).
- **Bare hours mean afternoon.** "call mom at 3" / "3시 회의" → 15:00 when no am/pm is given and
  the hour is 1–7. Tasks at 3am are rare; mis-parsing them is cheaper than mis-parsing 3pm.
- **Timed captures become scheduled blocks.** If the input carries a time ("gym tmrw 7pm"), the
  task gets `dueAt` *and* `scheduledStart/End` (duration or the 30-minute default), so it shows on
  the timeline even with time-blocking off. Date-only input sets `dueAt` only.
- **"After completion" recurrence.** RRULE has no such concept. We store it as a standard rule plus
  an extension part: `FREQ=DAILY;INTERVAL=3;X-HEULEUM-FROM=COMPLETION`. `X-` parts are stripped
  before handing the rule to rrule.js, so the stored value stays RFC 5545-compatible.
- **Recurring completion creates a new task.** Completing a recurring task marks it done (history
  is kept) and inserts the next instance with a fresh id, rather than mutating dates in place.
  This keeps undo and sync simple.
- **One frontend for desktop and web.** `apps/web` is the whole UI; the Tauri shell loads the
  same bundle. Secondary windows (island, capture, tray, timer, widgets) are the same app opened
  with `?view=…`, so they share state code and stay in step through a small event bus (Tauri
  events on desktop, `BroadcastChannel` on the web).
- **WebLLM runs in a Web Worker.** WebLLM has no "pause download". Running it in a worker lets
  Pause terminate the worker; Resume starts a new one, and shards already in the browser cache
  are skipped, so progress is kept.
- **Sounds are synthesized.** Ambient sounds (rain, river, ocean, window, brown noise) and the
  completion "drop" are generated with Web Audio instead of shipping audio files: no licensing
  questions, a smaller bundle, and they loop with no seams.
- **Stable ids for synced calendar events and imports.** Event ids are a SHA-256-derived UUID of
  `provider + calendarId + externalId`, and imported tasks hash their source id the same way. Two
  devices syncing the same Google calendar, or importing the same file twice, produce the same
  records instead of duplicates.
- **Heavy code loads on demand.** libsodium (sync) and WebLLM/Whisper (Mul, voice) are dynamic
  imports. The PWA precaches only the app shell (~2 MB); AI runtimes and font subsets are cached
  the first time they're used.
- **Explicit CSS targets.** With only an ES target, the CSS minifier kept just
  `-webkit-backdrop-filter`, and Chromium lost the glass blur. `build.cssTarget` names every engine,
  and stylesheets list the prefixed property first.
- **Sync data key lives in the device secret store.** After unlocking, the raw data key is kept in
  the OS keychain (desktop) or a non-extractable-key encrypted IndexedDB entry (web), so the
  passphrase is needed once per device. Signing out deletes it.
- **Sign-in with a password signs up if needed.** If the email is unknown, a password sign-in
  creates the account. That saves a separate sign-up screen for an optional feature.
- **Plain digits switch tabs.** `1`–`8` work without a modifier, as well as `Ctrl/⌘+1–8`.
  Shortcuts are disabled until onboarding is finished, so typing there can't trigger actions.
- **Morning ritual opens itself once.** On the first launch of the day between the morning-plan
  time and noon (the weekly review on the chosen weekday). Evening and weekly reviews otherwise
  come from a notification or the command palette, so nothing pops up uninvited later in the day.
