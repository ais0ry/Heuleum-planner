<p align="center"><img src="assets/logo.svg" width="96" alt="Heuleum logo"></p>

<h1 align="center">Heuleum (흐름)</h1>
<p align="center"><b>Let your day flow.</b></p>

Heuleum is a free, open-source planner for one person. It is fast to capture into, calm to look
at, and works fully offline. It runs on macOS, Windows and the web from one codebase.

- **Capture in under two seconds.** Type `gym tmrw 7pm 1h #health !2 @Fitness` and Heuleum
  understands the date, time, duration, tag, priority and project in English, Russian and Korean.
  Every part shows as a chip you can remove. A global hotkey (desktop) or `N` (web) opens capture.
- **Mul (물), a local AI.** Mul plans your day, reschedules leftovers, splits big tasks and answers
  "what's left this week?". It runs entirely on your device: llama.cpp on desktop (or your Ollama),
  WebLLM in the browser. Nothing you write is sent to a server. On _Full autopilot_, every change
  Mul makes is logged and can be undone, one at a time or all of today's at once. Mul never
  deletes anything and never edits calendar events it didn't create.
- **Today, Week, Projects, Calendar, Journal, Focus.** Habits, goals, recurring tasks, Markdown
  notes with `[[wiki links]]`, drag and drop, and optional time-blocking (off by default).
- **Focus mode.** 25/5, 50/10 or custom timers, synthesized ambient sounds, and site blocking
  (desktop). An island pill and a menu-bar countdown keep the current block in view.
- **Your data stays yours.** It's stored locally (SQLite on desktop, IndexedDB on web). Sync is
  optional and end-to-end encrypted (Argon2id + XChaCha20-Poly1305). The server only sees
  ciphertext, and a recovery key is the only way back in. Calendar tokens never leave the device.

## Quick start

```bash
pnpm install
pnpm dev            # web app at http://localhost:5173
pnpm desktop:dev    # desktop app (needs Rust; on Linux also the WebKitGTK dev packages)
```

| Command                        | What it does                                                                 |
| ------------------------------ | ---------------------------------------------------------------------------- |
| `pnpm test`                    | Unit tests (parser, recurrence, scheduler, storage, sync, crypto, Mul, i18n) |
| `pnpm test:e2e`                | Playwright: capture → plan → complete, keyboard, multi-window, focus, island |
| `pnpm lint` / `pnpm typecheck` | ESLint and strict TypeScript                                                 |
| `pnpm build:web`               | Production PWA in `apps/web/dist`                                            |
| `pnpm desktop:build`           | Installers (`.dmg`, `.exe`/`.msi`)                                           |
| `pnpm icons`                   | Regenerate every icon from `assets/app-icon.svg`                             |

Optional integrations are configured with public client IDs in `apps/web/.env.local`
(see `.env.example`). Leave them empty and the app simply hides those options.

### Encrypted sync (optional)

1. Create a Supabase project and run `supabase/migrations/0001_sync.sql`.
2. Enable the sign-in methods you want: email, Google, Apple. Add `heuleum://auth` and your web
   origin as redirect URLs.
3. Put the project URL and anon key in `.env.local`.

Row-level security limits every row to its owner. Rows hold only
`{ id, entityType, version, updatedAt, ciphertext, nonce }`.

## Keyboard

| Key                    | Action                          |
| ---------------------- | ------------------------------- |
| `⌘/Ctrl K`             | Command palette                 |
| `N` · `⌘/Ctrl N`       | New task                        |
| `⌘/Ctrl J`             | Ask Mul                         |
| `1`–`8` · `⌘/Ctrl 1–8` | Switch tab                      |
| `Space`                | Complete selected               |
| `E` / `Enter`          | Edit                            |
| `D` `P` `T` `M`        | Date, priority, tag, move       |
| `F`                    | Focus on selected               |
| `S`                    | Split with Mul                  |
| `G`                    | Grab, then move with arrow keys |
| `?`                    | All shortcuts                   |

## Project layout

```
apps/web          React UI for every platform (and every desktop window, via ?view=…)
apps/desktop      Tauri 2 shell: keychain, tray, island, hotkey, focus blocking, llama.cpp
packages/core     Model, capture parser (EN/RU/KO), recurrence, scheduler
packages/storage  Storage interface: SQLite, IndexedDB, memory; Repo with outbox and clocks
packages/sync     E2E crypto, field-level last-writer-wins merge, sync engine, Supabase transport
packages/mul      Local runtimes, tool API, planner, autopilot log with undo
packages/ui       Design tokens, glass components, motion, sounds
packages/i18n     English, Russian, Korean
```

Design decisions and their reasons are in [DECISIONS.md](DECISIONS.md).

## Releasing

Pushing a `v*` tag runs `.github/workflows/release.yml`. It builds signed installers into a draft
release. Set these first:

- `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (secrets), and the matching
  public key as the `TAURI_UPDATER_PUBKEY` variable. Generate them with `pnpm --filter
@heuleum/desktop tauri signer generate`.
- For notarised macOS builds: `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`,
  `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`.

## License

[MIT](LICENSE)
