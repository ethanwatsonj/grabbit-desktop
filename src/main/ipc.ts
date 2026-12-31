import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, systemPreferences } from 'electron'
import fs from 'fs'
import path from 'path'
import { IPC } from '../shared/ipc'
import { keyHint } from '../shared/keyHint'
import { needsTidying } from '../shared/needsTidying'
import type {
  AiStatus,
  AppSettings,
  CaptureLocationSnapshot,
  CaptureRecord,
  ImportImageInput,
  LibraryChatMessage,
  LibraryChatThread,
  LibraryPrimaryView,
  LibrarySearchResult,
  OrganizeProvider,
  OrganizeSuggestion,
  ReadFileDataUrlOptions,
  ReadFileDataUrlResult,
  RestoreCaptureRequest
} from '../shared/types'
import {
  getSettings,
  setSettings,
  setOrganizeProvider,
  ORGANIZING_STYLE_KEYS
} from './storage/settings'
import { describeOrganizingStyle } from './organize/organizingStyle'
import {
  askLibraryChat,
  backfillLibraryChatTitles,
  scheduleLibraryChatTitle
} from './organize/libraryChat'
import {
  bootstrapLibraryChats,
  createLibraryChatThread,
  deleteLibraryChatThread,
  getLibraryChatThread,
  listLibraryChatThreads,
  openLibraryChatThread,
  saveLibraryChatThread
} from './storage/libraryChatStore'
import {
  createProject,
  deleteCapture,
  deleteProject,
  getCapture,
  importImageFiles,
  listCaptures,
  mergeProjects,
  moveCaptureToProject,
  renameCaptureFile,
  renameProject,
  restoreCapture,
  revealTrashedCapture,
  updateCapture
} from './storage/history'
import { browseLibraryFolder, listProjectFolders, stableId } from './storage/libraryBrowser'
import { listProjectContents } from './storage/projectContents'
import { resolveDestination } from './storage/destination'
import { knownContents } from './storage/imageContents'
import { restartLibraryWatch } from './storage/libraryWatch'
import {
  connectWorkspaces,
  listWorkspaces,
  removeWorkspace,
  switchWorkspace
} from './storage/workspaces'
import { getApiKey, hasApiKey, peekApiKey, setApiKey } from './storage/secrets'
import { takeScreenshot, listWindowsForPicker } from './capture/captureService'
import {
  beginRecording,
  cancelRecording,
  finalizeRecording,
  getRecordingState,
  recordingTempPath
} from './capture/recordingService'
import {
  getHelperStatus,
  openAccessibilityPrefs,
  openScreenRecordingPrefs
} from './helper/nativeHelper'
import { ensureLocalFile, getCloudAvailability } from './storage/cloudFile'
import { coverPathFor, originalsDir, thumbsDir } from './storage/paths'
import { copyCover, replaceKeepingOriginal } from './storage/safeFiles'
import { searchCaptures } from '../shared/librarySearch'
import { isVisualFile } from '../shared/mediaFiles'
import {
  ensureVideoCoverImage,
  existingLocalThumb,
  isVideoFilePath
} from './storage/videoCover'
import {
  forgetTidyOutcome,
  recordTidyOutcome,
  renameTidyFeedbackProject
} from './organize/tidyFeedback'
import { applyOrganize, revertOrganize, suggestOrganize } from './organize/organizeService'
import {
  cancelToTidyRuns,
  dismissToTidy,
  getToTidySnapshot,
  readySuggestionFor,
  nudgeToTidyQueue,
  remapToTidyId,
  removeFromToTidy,
  runNowToTidy,
  undismissToTidy
} from './organize/toTidyQueue'
import {
  closeWindowByKey,
  getRoutePayload,
  resolveRegionSelection,
  revealInFinder,
  showAnnotate,
  showCaptureBar,
  showKitchenSink,
  showLibrary,
  showOnboarding,
  showRegionPicker,
  showSettings,
  showToast,
  showWindowPicker
} from './windows/windowManager'
import { refreshTrayMenu } from './tray'
import { reregisterShortcuts } from './shortcuts'

type OpenCapture = Pick<CaptureRecord, 'id' | 'kind' | 'path' | 'thumbnailPath'>

/**
 * The capture an annotator or toast window is showing. It may be from the folder
 * used before a switch, where a lookup by id no longer finds it.
 */
function captureShownIn(webContentsId: number, captureId: string): OpenCapture | undefined {
  const found = getCapture(captureId)
  if (found) return found
  const shown = getRoutePayload(webContentsId) as
    | { captureId?: string; path?: string; kind?: CaptureRecord['kind'] }
    | null
    | undefined
  if (shown?.captureId !== captureId || !shown.path || !shown.kind) return undefined
  if (!fs.existsSync(shown.path)) return undefined
  return { id: captureId, kind: shown.kind, path: shown.path }
}

export function registerIpc(): void {
  ipcMain.handle(IPC.settingsGet, () => getSettings())
  ipcMain.handle(IPC.settingsSet, (_e, partial: Partial<AppSettings>) => {
    const sanitized = { ...partial }
    for (const key of ORGANIZING_STYLE_KEYS) {
      delete sanitized[key]
    }
    // Changing folders goes through workspaces:switch.
    delete sanitized.destinationFolder
    const next = setSettings(sanitized)
    if (partial.shortcuts !== undefined) {
      reregisterShortcuts()
    }
    refreshTrayMenu()
    return next
  })
  ipcMain.handle(IPC.settingsPickFolder, async () => {
    const res = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory']
    })
    if (res.canceled || !res.filePaths[0]) return getSettings()
    const next = setSettings({ destinationFolder: res.filePaths[0] })
    restartLibraryWatch()
    return next
  })
  ipcMain.handle(IPC.workspacesList, () => listWorkspaces())
  ipcMain.handle(IPC.workspacesConnect, async () => {
    const res = await dialog.showOpenDialog({
      buttonLabel: 'Connect',
      properties: ['openDirectory', 'createDirectory', 'multiSelections']
    })
    if (!res.canceled) connectWorkspaces(res.filePaths)
    return listWorkspaces()
  })
  ipcMain.handle(IPC.workspacesSwitch, (_e, folder: string) => {
    if (typeof folder === 'string' && switchWorkspace(folder)) restartLibraryWatch()
    return listWorkspaces()
  })
  ipcMain.handle(IPC.workspacesRemove, (_e, folder: string) => {
    if (typeof folder === 'string') removeWorkspace(folder)
    return listWorkspaces()
  })

  ipcMain.handle(IPC.historyList, () => {
    // Return disk list first — never block Library open on To Tidy / Keychain.
    const list = listCaptures()
    // Files dropped into None / project folders should enter To Tidy soon after
    // listing, without stalling this IPC on the main-thread Keychain path.
    setImmediate(() => nudgeToTidyQueue())
    return list
  })
  ipcMain.handle(IPC.libraryBrowse, (_e, relativePath: string, view: LibraryPrimaryView) =>
    browseLibraryFolder(relativePath || '', view || 'all')
  )
  ipcMain.handle(IPC.librarySearch, (_e, query: string): LibrarySearchResult => {
    const captures = listCaptures()
    const { byPath, unread } = knownContents(captures.map((c) => c.path))
    const searchable = captures.map((c) => ({
      id: c.id,
      name: c.displayName || path.parse(c.path).name,
      project: c.projectTag,
      contents: byPath.get(c.path)
    }))
    return { matches: searchCaptures(String(query ?? ''), searchable), unread }
  })
  ipcMain.handle(IPC.libraryListProjects, () => listProjectFolders())
  ipcMain.handle(IPC.libraryProjectContents, () => listProjectContents())
  ipcMain.handle(IPC.libraryCreateProject, (_e, name: string) => {
    const result = createProject(name)
    if (result.ok) refreshTrayMenu()
    return result
  })
  ipcMain.handle(IPC.libraryRenameProject, (_e, from: string, to: string) => {
    const result = renameProject(from, to)
    if (result.ok) {
      renameTidyFeedbackProject(from, to)
      for (const { fromId, toId } of result.remaps) remapToTidyId(fromId, toId)
      nudgeToTidyQueue()
      refreshTrayMenu()
    }
    return result
  })
  ipcMain.handle(IPC.libraryMergeProjects, async (_e, from: string, to: string) => {
    const result = await mergeProjects(from, to)
    if (result.ok) {
      renameTidyFeedbackProject(from, to)
      for (const { fromId, toId } of result.remaps) remapToTidyId(fromId, toId)
      nudgeToTidyQueue()
      refreshTrayMenu()
    }
    return result
  })
  ipcMain.handle(IPC.libraryDeleteProject, async (_e, name: string) => {
    const result = await deleteProject(name)
    if (result.ok) {
      for (const id of result.removedIds) removeFromToTidy(id)
      nudgeToTidyQueue()
      refreshTrayMenu()
    }
    return result
  })
  ipcMain.handle(IPC.historyRename, (_e, id: string, newBaseName: string) => {
    const original = readySuggestionFor(id)
    const record = renameCaptureFile(id, newBaseName)
    if (!record) return null
    const nextId = stableId(record.path)
    recordTidyOutcome(original, record, nextId, id)
    if (nextId !== id) remapToTidyId(id, nextId)
    // Manual tidy (custom name + project) must leave To Tidy — nudge alone can
    // keep userRequested ready drafts around forever.
    if (!needsTidying(record)) {
      removeFromToTidy(id)
      if (nextId !== id) removeFromToTidy(nextId)
    }
    nudgeToTidyQueue()
    refreshTrayMenu()
    return { ...record, id: nextId }
  })
  ipcMain.handle(IPC.historyGet, (_e, id: string) => {
    return getCapture(id) || listCaptures().find((c) => c.id === id)
  })
  ipcMain.handle(IPC.historyUpdate, (_e, id: string, patch: Partial<CaptureRecord>) => {
    const original = patch.projectTag !== undefined ? readySuggestionFor(id) : null
    const record =
      patch.projectTag !== undefined
        ? moveCaptureToProject(id, patch.projectTag || undefined)
        : updateCapture(id, patch)
    if (record) {
      const nextId = stableId(record.path)
      if (patch.projectTag !== undefined) recordTidyOutcome(original, record, nextId, id)
      if (nextId !== id) remapToTidyId(id, nextId)
      if (patch.projectTag !== undefined && !record.projectTag) undismissToTidy(nextId)
      if (!needsTidying(record)) {
        removeFromToTidy(id)
        if (nextId !== id) removeFromToTidy(nextId)
      }
      nudgeToTidyQueue()
      return { ...record, id: nextId }
    }
    return record
  })
  ipcMain.handle(IPC.historyDelete, async (_e, id: string) => {
    const result = await deleteCapture(id)
    removeFromToTidy(id)
    refreshTrayMenu()
    return result
  })
  ipcMain.handle(IPC.historyRestore, async (_e, req: RestoreCaptureRequest) => {
    const record = await restoreCapture(req)
    // Restored captures may need tidying again — rejoin the background queue.
    nudgeToTidyQueue()
    refreshTrayMenu()
    return record ? { ...record, id: stableId(record.path) } : null
  })
  ipcMain.handle(IPC.historyReveal, (_e, id: string) => {
    const item = getCapture(id)
    if (item) revealInFinder(item.path)
  })
  ipcMain.handle(IPC.historyRevealPath, (_e, filePath: string) => {
    if (typeof filePath === 'string' && filePath) revealInFinder(filePath)
  })
  ipcMain.handle(
    IPC.historyRevealTrashed,
    async (_e, req: { originalPath?: string; trashPath?: string }) => {
      if (!req || typeof req.originalPath !== 'string' || !req.originalPath) return false
      const hint = typeof req.trashPath === 'string' ? req.trashPath : undefined
      return revealTrashedCapture(req.originalPath, hint)
    }
  )
  ipcMain.handle(IPC.historyCopy, async (_e, id: string) => {
    const item = getCapture(id)
    if (!item?.path || !fs.existsSync(item.path)) return false
    try {
      const ensured = await ensureLocalFile(item.path, { reason: 'copy' })
      if (!ensured.ok) return false
      if (item.kind === 'screenshot') {
        const image = nativeImage.createFromPath(item.path)
        if (image.isEmpty()) return false
        clipboard.writeImage(image)
        return true
      }
      // Recordings / audio — Finder-style file copy for paste into folders & apps.
      const escaped = item.path
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
      const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<array>
\t<string>${escaped}</string>
</array>
</plist>
`
      clipboard.writeBuffer('NSFilenamesPboardType', Buffer.from(plist))
      return true
    } catch {
      return false
    }
  })
  ipcMain.handle(IPC.historyImportImages, (_e, items: ImportImageInput[]) => {
    if (!Array.isArray(items) || items.length === 0) return []
    const imported = importImageFiles(items)
    if (imported.length > 0) {
      nudgeToTidyQueue()
      refreshTrayMenu()
    }
    return imported
  })

  ipcMain.handle(IPC.captureFullscreen, async () => takeScreenshot('fullscreen'))
  ipcMain.handle(IPC.captureRegion, async () => {
    const region = await showRegionPicker()
    if (!region || region.width < 2 || region.height < 2) return null
    return takeScreenshot('region', { region })
  })
  ipcMain.handle(IPC.captureWindow, async () => {
    showWindowPicker()
    return null
  })
  ipcMain.handle(IPC.captureBarShow, () => {
    showCaptureBar()
  })

  ipcMain.handle(IPC.recordStart, async (_e, opts: { mode: 'fullscreen' | 'region' | 'window'; micEnabled: boolean }) => {
    return beginRecording(opts)
  })
  ipcMain.handle(IPC.recordStop, async (_e, tempPath?: string) => {
    if (tempPath) return finalizeRecording(tempPath)
    cancelRecording()
    return null
  })
  ipcMain.handle(IPC.recordStatus, () => getRecordingState())
  ipcMain.handle('record:temp-path', () => recordingTempPath())
  ipcMain.handle('record:write-and-finalize', async (_e, base64: string) => {
    const tempPath = recordingTempPath()
    fs.writeFileSync(tempPath, Buffer.from(base64, 'base64'))
    return finalizeRecording(tempPath)
  })
  ipcMain.handle('capture:list-windows', () => listWindowsForPicker())

  ipcMain.handle(IPC.annotateOpen, async (_e, captureId: string) => {
    const item = getCapture(captureId)
    if (!item) return false
    const ensured = await ensureLocalFile(item.path, { reason: 'annotate' })
    if (!ensured.ok) return false
    showAnnotate({ captureId: item.id, path: item.path, kind: item.kind })
    return true
  })
  ipcMain.handle(
    IPC.annotateSave,
    async (e, captureId: string, dataUrl: string, opts?: { copy?: boolean }) => {
      const item = captureShownIn(e.sender.id, captureId)
      // The annotator makes pictures. Never write one over a recording.
      if (!item || !isVisualFile(item.path) || isVideoFilePath(item.path)) return false
      const bytes = Buffer.from(dataUrl.replace(/^data:image\/\w+;base64,/, ''), 'base64')
      if (nativeImage.createFromBuffer(bytes).isEmpty()) return false
      try {
        replaceKeepingOriginal(item.path, bytes, originalsDir())
      } catch (err) {
        console.error('[grabbit] could not save the edited picture', item.path, err)
        return false
      }
      if (item.thumbnailPath) {
        try {
          copyCover(item.path, item.thumbnailPath, thumbsDir())
        } catch {
          /* thumbnail is disposable cache */
        }
      }
      if (opts?.copy !== false) {
        try {
          clipboard.writeImage(nativeImage.createFromPath(item.path))
        } catch {
          /* ignore */
        }
      }
      return true
    }
  )

  ipcMain.handle(IPC.libraryShow, () => {
    showLibrary()
  })
  ipcMain.handle(IPC.settingsShow, () => {
    showSettings()
  })
  ipcMain.handle(IPC.kitchenSinkShow, () => {
    showKitchenSink()
  })
  ipcMain.handle(IPC.kitchenSinkToast, (_e, message: string, withAction?: boolean) => {
    showToast({
      captureId: '',
      path: '',
      kind: 'screenshot',
      message,
      actionTitle: withAction ? 'Open' : undefined
    })
  })
  ipcMain.handle(IPC.onboardingShow, () => {
    showOnboarding()
  })
  ipcMain.handle(IPC.onboardingComplete, () => {
    setSettings({ onboardingComplete: true })
    closeWindowByKey('onboarding')
    return getSettings()
  })

  ipcMain.handle(IPC.permissionsScreen, () => {
    if (process.platform !== 'darwin') return true
    return systemPreferences.getMediaAccessStatus('screen') === 'granted'
  })
  ipcMain.handle(IPC.permissionsAccessibility, () => {
    if (process.platform !== 'darwin') return true
    return systemPreferences.isTrustedAccessibilityClient(false)
  })
  ipcMain.handle(IPC.permissionsOpenScreen, () => openScreenRecordingPrefs())
  ipcMain.handle(IPC.permissionsOpenAccessibility, () => openAccessibilityPrefs())

  ipcMain.handle(IPC.aiStatus, async (): Promise<AiStatus> => {
    const helper = await getHelperStatus()
    return {
      // File presence and in-memory keys only — decrypting here can freeze Settings
      // on Keychain prompts. Never send more of a key than its hint.
      geminiConnected: hasApiKey('gemini'),
      geminiKeyHint: keyHint(peekApiKey('gemini')),
      openAICompatConnected: hasApiKey('openAICompat'),
      openAICompatKeyHint: keyHint(peekApiKey('openAICompat')),
      appleFMAvailable: helper.appleFMAvailable,
      provider: getSettings().organizeProvider,
      helper
    }
  })
  ipcMain.handle(IPC.aiConnectGemini, (_e, apiKey: string) => {
    setApiKey('gemini', apiKey)
    nudgeToTidyQueue()
    return { geminiConnected: hasApiKey('gemini') }
  })
  ipcMain.handle(IPC.aiDisconnectGemini, () => {
    setApiKey('gemini', null)
    return { geminiConnected: false }
  })
  ipcMain.handle(IPC.aiConnectOpenAICompat, (_e, apiKey: string) => {
    setApiKey('openAICompat', apiKey)
    nudgeToTidyQueue()
    return { openAICompatConnected: hasApiKey('openAICompat') }
  })
  ipcMain.handle(IPC.aiDisconnectOpenAICompat, () => {
    setApiKey('openAICompat', null)
    return { openAICompatConnected: false }
  })
  ipcMain.handle(IPC.aiSetProvider, (_e, provider: OrganizeProvider) => {
    setOrganizeProvider(provider)
    nudgeToTidyQueue()
    return getSettings()
  })

  ipcMain.handle(IPC.organizeSuggest, async (_e, captureId: string) =>
    // Never Keychain-unlock here — decrypt can ANR the library window.
    suggestOrganize(captureId, { allowDownload: true, allowKeychainUnlock: false })
  )
  ipcMain.handle(IPC.organizeApply, (_e, suggestion: OrganizeSuggestion) => {
    const fromId = suggestion.captureId
    // The payload carries the user's edits; the queue still has Tidy's own version.
    const original = readySuggestionFor(fromId)
    const result = applyOrganize(suggestion)
    if (result) {
      const record = getCapture(result.captureId)
      if (record) recordTidyOutcome(original, record, result.captureId, fromId)
      // Drop the queue entry under both pre- and post-rename ids — path-hash
      // ids change on rename/move, and a missed remove leaves a ready draft
      // that hydrate will slap back onto the preview.
      removeFromToTidy(fromId)
      if (result.captureId !== fromId) {
        remapToTidyId(fromId, result.captureId)
        removeFromToTidy(result.captureId)
      }
      nudgeToTidyQueue()
    }
    refreshTrayMenu()
    return result
  })
  ipcMain.handle(IPC.organizeDismiss, () => true)
  ipcMain.handle(
    IPC.organizeRevert,
    (_e, snapshot: CaptureLocationSnapshot & { captureId: string }) => {
      const result = revertOrganize(snapshot)
      if (result) {
        forgetTidyOutcome(snapshot.captureId)
        forgetTidyOutcome(result.captureId)
      }
      if (result) nudgeToTidyQueue()
      refreshTrayMenu()
      return result
    }
  )
  ipcMain.handle(IPC.organizeDescribeStyle, () => describeOrganizingStyle())
  ipcMain.handle(
    IPC.libraryChatAsk,
    (
      _e,
      message: string,
      history: LibraryChatMessage[] = [],
      preferredProvider?: 'appleFM' | 'gemini' | null
    ) => askLibraryChat(message, history, preferredProvider)
  )
  ipcMain.handle(IPC.libraryChatBootstrap, () => {
    const res = bootstrapLibraryChats()
    backfillLibraryChatTitles()
    return res
  })
  ipcMain.handle(IPC.libraryChatList, () => {
    const list = listLibraryChatThreads()
    backfillLibraryChatTitles()
    return list
  })
  ipcMain.handle(IPC.libraryChatGet, (_e, id: string) => getLibraryChatThread(id))
  ipcMain.handle(IPC.libraryChatSave, (_e, thread: LibraryChatThread) => {
    const res = saveLibraryChatThread(thread)
    if (res.ok) scheduleLibraryChatTitle(res.thread.id)
    return res
  })
  ipcMain.handle(IPC.libraryChatOpen, (_e, id: string) => openLibraryChatThread(id))
  ipcMain.handle(IPC.libraryChatCreate, () => createLibraryChatThread())
  ipcMain.handle(IPC.libraryChatDelete, (_e, id: string) => deleteLibraryChatThread(id))

  ipcMain.handle(IPC.toTidyGet, () => getToTidySnapshot())
  ipcMain.handle(IPC.toTidyDismiss, (_e, captureId: string) => dismissToTidy(captureId))
  ipcMain.handle(IPC.toTidyNudge, () => {
    nudgeToTidyQueue()
    return getToTidySnapshot()
  })
  ipcMain.handle(IPC.toTidyRunNow, (_e, captureIds: string[]) =>
    runNowToTidy(Array.isArray(captureIds) ? captureIds : [])
  )
  ipcMain.handle(IPC.toTidyCancel, (_e, captureIds: string[]) =>
    cancelToTidyRuns(Array.isArray(captureIds) ? captureIds : [])
  )

  ipcMain.handle(IPC.toastOpenAnnotate, (e, captureId: string) => {
    const item = captureShownIn(e.sender.id, captureId)
    closeWindowByKey('toast')
    if (item) showAnnotate({ captureId: item.id, path: item.path, kind: item.kind })
  })
  ipcMain.handle(IPC.toastDismiss, () => closeWindowByKey('toast'))

  ipcMain.on(IPC.regionSelected, (_e, region) => {
    resolveRegionSelection(region)
  })
  ipcMain.on(IPC.regionCancel, () => {
    resolveRegionSelection(null)
  })
  ipcMain.handle(IPC.windowSelected, async (_e, _sourceId: string) => {
    closeWindowByKey('window-pick')
    // Window-specific crop still relies on helper; fallback to fullscreen
    return takeScreenshot('window')
  })
  ipcMain.on(IPC.windowCancel, () => closeWindowByKey('window-pick'))

  ipcMain.handle(IPC.helperStatus, () => getHelperStatus())
  ipcMain.handle(IPC.appQuit, () => app.quit())
  ipcMain.handle(IPC.getRoutePayload, (e) => getRoutePayload(e.sender.id))

  ipcMain.handle(IPC.fileCloudStatus, async (_e, filePath: string) => {
    if (typeof filePath !== 'string' || !filePath) {
      return { state: 'unknown', isUbiquitous: false, fileSize: 0, fileAllocatedSize: 0 }
    }
    return getCloudAvailability(filePath)
  })

  ipcMain.handle(IPC.fileEnsureLocal, async (_e, filePath: string) => {
    if (typeof filePath !== 'string' || !filePath) {
      return { ok: false, state: 'unknown', downloaded: false }
    }
    return ensureLocalFile(filePath, { reason: 'explicit' })
  })

  ipcMain.handle(
    IPC.fileReadDataUrl,
    async (_e, filePath: string, opts?: ReadFileDataUrlOptions): Promise<ReadFileDataUrlResult> => {
      if (typeof filePath !== 'string' || !filePath) return null
      if (!fs.existsSync(filePath)) return { unavailable: 'missing' }

      const allowDownload = opts?.allowDownload !== false
      const availability = await getCloudAvailability(filePath)
      if (availability.state === 'cloudOnly' || availability.state === 'downloading') {
        if (!allowDownload) {
          return {
            unavailable: availability.state === 'downloading' ? 'downloading' : 'cloudOnly'
          }
        }
        const ensured = await ensureLocalFile(filePath, { reason: 'read' })
        if (!ensured.ok) {
          return { unavailable: ensured.state === 'downloading' ? 'downloading' : 'cloudOnly' }
        }
      }

      const lower = filePath.toLowerCase()
      const isVideo = isVideoFilePath(filePath)
      // Cover / grid reads must never ship movie bytes — To Tidy blanks when
      // several recordings load at once, and files over 12MB are refused.
      const asCover = opts?.asCover === true || (isVideo && !allowDownload)

      if (isVideo && asCover) {
        const image = await ensureVideoCoverImage(filePath)
        if (!image || image.isEmpty()) return null
        tryBackfillThumb(filePath, image)
        const thumbPath = existingLocalThumb(filePath)
        if (thumbPath) {
          const item = getCapture(stableId(filePath))
          if (item && item.thumbnailPath !== thumbPath) {
            updateCapture(item.id, { thumbnailPath: thumbPath })
          }
        }
        return image.toDataURL()
      }

      // Images: decode via nativeImage and downscale so To Tidy can load dozens
      // of covers without saturating IPC (full-res thumbs are often multi‑MB).
      if (!isVideo) {
        const image = nativeImage.createFromPath(filePath)
        if (image.isEmpty()) return null
        const fullResolution = opts?.fullResolution === true
        const { width, height } = image.getSize()
        const maxEdge = 512
        const scaled =
          !fullResolution && (width > maxEdge || height > maxEdge)
            ? image.resize({
                width: width >= height ? maxEdge : undefined,
                height: height > width ? maxEdge : undefined,
                quality: 'better'
              })
            : image

        // Backfill a local Application Support thumb the first time a local
        // destination image is opened, so later iCloud eviction stays grid-friendly.
        if (allowDownload && availability.state === 'local') {
          const thumb =
            width > maxEdge || height > maxEdge
              ? image.resize({
                  width: width >= height ? maxEdge : undefined,
                  height: height > width ? maxEdge : undefined,
                  quality: 'better'
                })
              : image
          tryBackfillThumb(filePath, thumb)
        }

        return scaled.toDataURL()
      }

      const buf = fs.readFileSync(filePath)
      // Huge media as base64 saturates IPC and blanks every To Tidy thumb.
      if (buf.length > 12 * 1024 * 1024) return null
      const mime = lower.endsWith('.webm')
        ? 'video/webm'
        : lower.endsWith('.mp4') || lower.endsWith('.m4v')
          ? 'video/mp4'
          : lower.endsWith('.mov')
            ? 'video/quicktime'
            : lower.endsWith('.avi')
              ? 'video/x-msvideo'
              : lower.endsWith('.mkv')
                ? 'video/x-matroska'
                : 'video/mp4'
      return `data:${mime};base64,${buf.toString('base64')}`
    }
  )

  // Forward stop requests already handled via webContents.send
  void BrowserWindow
}

/** Persist a downscaled cover under Application Support when missing. */
function tryBackfillThumb(filePath: string, image: Electron.NativeImage): void {
  try {
    const destRoot = resolveDestination()
    const resolved = path.resolve(filePath)
    const rootResolved = path.resolve(destRoot)
    if (resolved !== rootResolved && !resolved.startsWith(rootResolved + path.sep)) return

    const thumbPath = coverPathFor(filePath)
    if (fs.existsSync(thumbPath)) return
    fs.writeFileSync(thumbPath, image.toPNG())

    // Attach to manifest so Library prefers the local thumb next time.
    const item = getCapture(stableId(filePath))
    if (item && !item.thumbnailPath) {
      updateCapture(item.id, { thumbnailPath: thumbPath })
    }
  } catch {
    /* best-effort */
  }
}
