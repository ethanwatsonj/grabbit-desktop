# grabbit-desktop (Electron)

A free, native-feel macOS organizer for screenshots, recordings and images: a Library, and Tidy to name and file what lands in it. macOS takes the captures; Grabbit crops, trims and organizes them.

This repo’s **product on `main` is Electron** (Vite + React + TypeScript), with a **Swift/macOS helper** for Vision OCR and lossless video trimming.

## SwiftUI archive

The previous native SwiftUI/AppKit app is preserved for reference:

| Kind | Location |
|------|----------|
| Git branch | `archive/swiftui` |
| Git tag | `swiftui-archive` |
| In-repo copy | [`archive/swiftui/`](archive/swiftui/) |

Restore the old app tree:

```bash
git checkout archive/swiftui
```

## Requirements

- macOS 13+ (Apple FM parity targets newer macOS)
- Node.js 20+
- Xcode / Swift toolchain (for `native/helper`)

## Build & run

```bash
npm install
make helper    # builds native/helper → grabbit-helper
npm run dev    # electron-vite
npm test       # suggestion rules
npm run typecheck  # GitHub runs this, the tests and the build on every pull request
npm run eval:tidy  # how often Tidy picks the folder you chose (local, on-device)
```

Or:

```bash
make install
make dev
```

The app is menu-bar only (`LSUIElement`) — look for the rabbit / tray icon.

## Permissions

On first launch, onboarding walks through:

1. **Accessibility** — global keyboard shortcuts (grant **Grabbit**, not node / Electron / the helper)
2. **Save folder** — the folder Grabbit organizes. Connect more folders and switch between them in Settings → General; Grabbit works in one at a time.

In local/dev, `npm run dev` / `make dev` rebrands Electron as `Grabbit.app` (bundle id `ewew.design.grabbit-desktop`) so System Settings lists **Grabbit**. Prefer that over a VS Code Node launch when granting Accessibility. If an old **node** or **Electron** toggle is still enabled, remove it, open Accessibility prefs from the app, and enable **Grabbit**.

## Default shortcuts

| Shortcut | Action |
|----------|--------|
| ⌘7 | Show All (Capture Library) |
| ⌘, | Settings |

## Taking captures

Grabbit has no capture tools of its own. To send macOS screenshots and recordings to it, press ⌘⇧5, choose Options → Other Location, and pick your Grabbit folder. The built-in capture, recording and annotation code is at the tag `snapshot-2026-12-31`.

Crop and trim keep the first original in `~/Library/Application Support/Grabbit/Originals`. Trim works on .mov, .mp4 and .m4v.

## Architecture

- **Electron main** — tray, shortcuts, IPC, history, settings, Gemini + OpenAI-compatible BYOK (`safeStorage`)
- **React renderers** — library (with crop and trim), settings, toast, onboarding
- **`grabbit-helper`** — Vision OCR, lossless video trim; Apple FM hook point

History continues to use `~/Library/Application Support/Grabbit/` so existing manifests and destination mirrors migrate from the Swift app.

Product roadmap, feature inventory, and stability backlog: [`grabbit-plan/PLAN.md`](grabbit-plan/PLAN.md).

## Distribution

```bash
make dist
```

Produces `dist/grabbit-desktop.dmg` via electron-builder (`appId`: `ewew.design.grabbit-desktop`).

Notarize with your Developer ID flow after export.

## Version

Marketing version: **0.1.0**
