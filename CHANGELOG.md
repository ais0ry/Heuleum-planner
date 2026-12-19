# Changelog

## Unreleased

### Week 1 — Foundation

- pnpm monorepo, strict TypeScript, Vitest, Prettier.
- `@heuleum/core`: data model, EN/RU/KO capture parser with removable chips, RRULE recurrence
  (incl. "after completion"), deterministic scheduler, Today grouping, wiki links, search.
- `@heuleum/storage`: one `Storage` interface over SQLite (desktop), IndexedDB (web) and memory;
  `Repo` as the single write path with versions, per-field HLC clocks and an outbox.
- `@heuleum/sync`: Argon2id + XChaCha20-Poly1305 envelope with a recovery key, field-level
  last-writer-wins merge with tombstones, Supabase transport with RLS.
- `@heuleum/mul`: local runtimes (llama.cpp, Ollama, WebLLM), tool API, planner, autopilot log
  with per-action and batch undo.
- `@heuleum/ui` and `@heuleum/i18n`: glass design system, motion, synthesized sounds; EN/RU/KO.

### Weeks 2–3 — App

- Web app: Dashboard (customizable widgets), Today, Week, Projects and goals, Calendar, Journal,
  Focus, Settings, Mul activity; command palette, quick capture, task drawer, drag and drop,
  keyboard-first navigation.
- Mul panel with chat and tools, "Plan my day", rollover, split; morning, evening and weekly
  rituals; onboarding.
- Google Calendar (PKCE) and iCloud (CalDAV) sync done on the device; Google Tasks, Apple
  Reminders, `.ics` and `.csv` import with a preview.
- Local notifications with quiet hours and rate-limited nudges; local voice capture (Whisper).
- Installable PWA that precaches only the app shell.

### Week 4 — Desktop and release

- Tauri 2 shell: tray with countdown, island, quick-capture window, floating timer, desktop
  widgets, global hotkey, autostart, OS keychain, deep links, macOS vibrancy and Windows Mica.
- Focus blocking via the hosts file with crash recovery; gentle blocked-app reminders.
- On-demand, checksum-verified llama.cpp and model download.
- Playwright end-to-end tests; CI for web, Linux tests and macOS and Windows installers; release
  workflow.

### Fixed during QA

- Glass blur missing in Chromium builds (the CSS minifier dropped the unprefixed property).
- Space and Enter started a keyboard drag instead of completing and editing; drag moved to `G`.
- Escape in the task drawer also cleared the selection behind it.
- Typing a tab name in the palette and pressing Enter created a task instead of navigating.
- Shortcuts fired while typing in onboarding.
