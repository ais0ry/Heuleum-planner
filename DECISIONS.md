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
