# grabbit-desktop (Electron)

A free, native-feel macOS capture tool — screenshots, screen recording, annotations, Capture Library, and Tidy.

This repo’s **product on `main` is Electron** (Vite + React + TypeScript), with a **Swift/macOS helper** for ScreenCaptureKit, Vision OCR, and frontmost-window metadata.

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

- macOS 13+ (helper uses ScreenCaptureKit; Apple FM parity targets newer macOS)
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

1. **Screen Recording** — screenshots and recordings
2. **Accessibility** — global keyboard shortcuts (grant **Grabbit**, not node / Electron / the helper)
3. **Save folder** — where captures are written. Connect more folders and switch between them in Settings → General; Grabbit works in one at a time.

In local/dev, `npm run dev` / `make dev` rebrands Electron as `Grabbit.app` (bundle id `ewew.design.grabbit-desktop`) so System Settings lists **Grabbit**. Prefer that over a VS Code Node launch when granting Accessibility. If an old **node** or **Electron** toggle is still enabled, remove it, open Accessibility prefs from the app, and enable **Grabbit**.

## Default shortcuts

| Shortcut | Action |
|----------|--------|
| ⌘⇧3 | Grab full screen |
| ⌘⇧4 | Grab region |
| ⌘⇧5 | Capture Bar |
| ⌘7 | Show All (Capture Library) |
| ⌘, | Settings |
| Esc | Stop recording |

## Architecture

- **Electron main** — tray, shortcuts, IPC, history, settings, Gemini + OpenAI-compatible BYOK (`safeStorage`)
- **React renderers** — library, settings, annotate, video annotate, capture bar, region/window overlays, toast, onboarding
- **`grabbit-helper`** — ScreenCaptureKit screenshots, Vision OCR, frontmost window signature; Apple FM hook point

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
