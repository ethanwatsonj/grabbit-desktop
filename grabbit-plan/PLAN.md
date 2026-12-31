# Grabbit — Product Plan

Product plan for **Electron on `main`**. Swift archive: [`archive/swiftui/`](../archive/swiftui/). Parity checklist: [`PARITY.md`](../PARITY.md). Build & run: [`README.md`](../README.md).

A free, native-feeling macOS organizer for screenshots, recordings and images. Library and Tidy — menu-bar only, no paywall.

> **2026-12-31:** Grabbit became an organizer. Its own capture, recording and annotation were removed (code at tag `snapshot-2026-12-31`); macOS takes the captures. Crop and trim stay. Anything below about capturing, recording or annotating describes the earlier plan.

Positioned against CleanShot X (bloated), Shottr (no recording, not beautiful), and Xnapper (incomplete). Grabbit aims for: lightweight, beautiful, complete (screenshots + recording), annotations that stay out of the way, and a Capture Bar competitors don't have.

---

## Product snapshot

| | |
|--|--|
| **Stack** | Electron + React + TypeScript (electron-vite); Swift `grabbit-helper` for Vision OCR and video trim |
| **Version** | 0.1.0 |
| **Bundle ID** | `ewew.design.grabbit-desktop` |
| **Min macOS** | 13+ (helper / Apple FM targets newer where relevant) |
| **Shell** | Menu bar only (`LSUIElement`) — no Dock icon |
| **Distribution** | Direct DMG via electron-builder (not App Store); notarization not yet automated |
| **Data** | Captures in user-chosen destination folder; history under `~/Library/Application Support/Grabbit/` |

---

## Locked decisions

| Decision | Choice |
|----------|--------|
| **Product on `main`** | Electron — SwiftUI app is archive-only |
| **Pricing** | Free. No paywall. No bundled cloud API keys |
| **Save at capture** | Flat into the user's root folder — never block capture on analysis or folder suggestion |
| **Organize** | Deliberate post-capture pass in Capture Library only: suggest → accept / dismiss / edit. Nothing auto-renames or auto-moves |
| **Capture Library** | Disk-backed view of the save folder (browse + reconcile). Live FSEvents + folder-tree sidebar still open |
| **Default output** | Save to folder + copy screenshot to clipboard + toast preview |
| **Toast** | Click → annotation window |
| **Recording audio** | Mic opt-in; system audio opt-in (UI exists; mux incomplete — see inventory) |
| **Voice / Clip That** | Post-v1 |
| **AI for Tidy** | BYOK: Gemini and OpenAI-compatible (OpenRouter / Ollama / Groq / …). Apple FM toggle + helper hook incomplete |
| **Hotkeys** | Defaults ⌘⇧3 / ⌘⇧4 / ⌘⇧5 / ⌘7 / ⌘, — remappable in Settings |

### Historical pivot (brief)

Real-time toast-chip "auto-organize" was cut (2026-07-11). Capture-time folder guessing sat on the snip → annotate → ship path with thin signal. Organizing moved into the Library as a user-driven pass. Mapping / move / rename plumbing still powers Tidy suggestions there.

---

## Who it's for

Designers, engineers, marketing, and product people who need to show or explain digital work.

| # | Use case | Shape |
|---|----------|-------|
| 1 | "Hey, look at this" | Screenshot / recording is the point |
| 2 | "This is why X" | Explain a decision — capture supports the argument |

**Annotation needs (priority):** bug reports / QA → design feedback → marketing polish. Screenshot-first for the v1 gate; recording keeps shipping but is not the launch gate.

---

## Feature inventory

Status relative to Electron on `main`. Archive gaps also tracked in [`PARITY.md`](../PARITY.md).

### Crop and trim

| Status | Detail |
|--------|--------|
| **Shipped** | Crop images and trim videos in the Library; the first original is kept in Application Support |
| **Partial** | Trim covers .mov, .mp4 and .m4v, not .webm, .avi or .mkv |
| **Code** | `ImageCropper.tsx`, `VideoTrimmer.tsx`, `src/main/video/trimVideo.ts` |

### Library

| Status | Detail |
|--------|--------|
| **Shipped** | Show All grid / list; search; rename; project tags; reveal / delete; drag → project; intro modal; tray recents (3); group-by project; media filters |
| **Partial** | Disk browse + reconcile on open / destination change — not live FSEvents; sidebar is flat / grouped, not a folder outline tree |
| **Missing** | Live Finder sync (FSEvents); folder-aware tree sidebar; batch "move selected to…" beyond drag; Settings UI for mapping-cache editability |
| **Code** | `src/renderer/src/windows/LibraryPage.tsx`, `src/main/storage/libraryBrowser.ts`, `history.ts` |

### Tidy / AI

| Status | Detail |
|--------|--------|
| **Shipped** | Suggest → accept / dismiss only; Gemini BYOK; OpenAI-compatible vision BYOK; heuristic strong-signal fallback; apply rename + move into project folder |
| **Partial** | Helper OCR + frontmost window signature when helper is present; Apple FM = Settings toggle + helper stub |
| **Missing** | Full FoundationModels content tagging on supported OS |
| **Code** | `src/main/organize/organizeService.ts`, `gemini.ts`, `openaiCompat.ts`, `shared.ts`, `src/main/helper/nativeHelper.ts` |

### Shell & settings

| Status | Detail |
|--------|--------|
| **Shipped** | Tray / menu bar; onboarding (Accessibility → save folder); Settings (destination, AI connect, remappable shortcuts, permissions); encrypted keys via `safeStorage`; design tokens + Kitchen Sink; app menu |
| **Partial** | Without helper, capture / OCR / FM degrade silently ("Chromium fallbacks") |
| **Missing** | Notarization automation in CI |
| **Code** | `src/main/tray.ts`, `shortcuts.ts`, `appMenu.ts`, `OnboardingPage`, `SettingsPage`, `storage/settings.ts`, `storage/secrets.ts` |

### Default hotkeys

| Shortcut | Action |
|----------|--------|
| ⌘7 | Show All (Capture Library) |
| ⌘, | Settings |

Remappable in Settings (`AppSettings.shortcuts`).

---

## Architecture (Electron)

```
src/
├── main/           tray, shortcuts, IPC, windows, capture, organize, storage, helper bridge
├── preload/        contextBridge → window.grabbit
├── renderer/       React pages (hash routes) + design system
└── shared/         IPC channel map, types, shortcut defaults
native/helper/      grabbit-helper (ScreenCaptureKit, Vision, Apple FM hook)
```

```mermaid
flowchart LR
  tray[Tray_Shortcuts] --> main[Main_IPC]
  main --> capture[Capture_Record]
  main --> storage[History_Settings_Secrets]
  main --> organize[Tidy_Providers]
  main --> helper[grabbit_helper]
  main --> windows[BrowserWindows]
  windows --> renderer[React_Pages]
```

**Capture loop:** hotkey / tray / Capture Bar → IPC → helper or `desktopCapturer` → write destination + history → clipboard (screenshots) → toast → annotate.

**Tidy loop:** Library → `organize:suggest` (OCR + signature + preferred provider → fallbacks → heuristic) → user accept / dismiss → rename / move on disk.

**Identity note (stability risk):** history manifest uses capture IDs; library browse uses path-hash `stableId`. Rename / move remaps IDs. Callers must treat post-organize ids as authoritative (`OrganizeApplyResult.captureId`).

**Renderer concentration:** most UI change cost sits in `LibraryPage.tsx` and `AnnotatePage.tsx` (large single files). Split when those areas are actively edited — not a prerequisite for feature work.

---

## Stability backlog

Make the existing product honest and reliable before large new features. Priority order:

1. **Helper packaging reliability** — silent Chromium / empty-OCR / stub-FM fallbacks when `grabbit-helper` is missing or not shipped in the DMG
2. **Record honesty** — wire system audio into the encode path or remove / disable the toggle; document WebM (not MP4) expectations
3. **Video annotate export** — re-encode path so Save ships markers into a real file (helper)
4. **Library identity** — reduce manifest vs path-hash churn (document contract first; refactor when Library is touched)
5. **Split god pages** when editing — `LibraryPage`, `AnnotatePage` (and prefer not growing `global.css` further without structure)
6. **IPC completeness** — register every channel in `src/shared/ipc.ts` (today some record / file helpers are ad-hoc)
7. **Minimal tests** — keep `npm run typecheck`; add unit coverage for organize sanitize / history helpers first
8. **Notarization CI** — required for trustworthy direct distribution

---

## Roadmap

### Stabilize 0.1.x

- Stability backlog items 1–3
- Honest UI for incomplete record features (no lying toggles)
- Helper present and verified in `make dist` output

### v0.2 — Library Finder Sync

Remainder of flagship organize surface:

- FSEvents (or equivalent) so Finder changes appear live
- Folder-aware tree / outline sidebar
- Batch move / organize polish
- Decide: editable mapping / tag rules in Settings?

### v0.3 — Recording parity

- System audio mux via helper
- Recording backgrounds live composite / encode
- Video annotate exporter usable end-to-end

### v1.0 — Launch

**Gate:** screenshot loop (capture → annotate → share) + solid Library organize (suggest / tag / move) + notarized DMG.

Recording and backgrounds keep shipping but do not block the v1.0 label once 0.1.x honesty + Library sync are solid.

Also: website / download page.

### Post-v1

- Command Bar (Spotlight-style text commands alongside Capture Bar)
- Voice "Clip That" (rolling mic buffer → clip last N seconds)
- Blur / redact annotation tool
- Snap guides on annotate canvas
- Remappable hotkeys polish (already remappable — system-chord UX)
- Loom-style hosted sharing (upload + URL) — only with explicit user action and no unbounded app-paid API

---

## Open questions

1. **Project tag = folder?** Lean yes for v1 (tag drives move into a project subfolder under the destination root).
2. **Batch Tidy UI** — inline per row + To Tidy sidebar (background pre-queue) + bulk multi-select
3. **Mapping cache in Settings** — show / edit remembered product → folder rules?
4. **Command Bar hotkey** — shared with Capture Bar (toggle) vs separate chord?
5. **Recording container** — stay on WebM for Electron simplicity, or prioritize helper MP4 for shareability?

---

## Related docs

| Doc | Role |
|-----|------|
| [`README.md`](../README.md) | Build, run, permissions, distribution |
| [`PARITY.md`](../PARITY.md) | Swift archive → Electron checklist (remaining gaps) |
| [`archive/swiftui/`](../archive/swiftui/) | Preserved native app reference |
