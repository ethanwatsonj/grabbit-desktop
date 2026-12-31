import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { IPC } from '../shared/ipc'
import type {
  AiStatus,
  FinderChanges,
  LibrarySearchResult,
  ProjectContents,
  Workspace
} from '../shared/types'

const api = {
  settingsGet: () => ipcRenderer.invoke(IPC.settingsGet),
  settingsSet: (partial: unknown) => ipcRenderer.invoke(IPC.settingsSet, partial),
  settingsPickFolder: () => ipcRenderer.invoke(IPC.settingsPickFolder),
  workspacesList: (): Promise<Workspace[]> => ipcRenderer.invoke(IPC.workspacesList),
  workspacesConnect: (): Promise<Workspace[]> => ipcRenderer.invoke(IPC.workspacesConnect),
  workspacesSwitch: (folder: string): Promise<Workspace[]> =>
    ipcRenderer.invoke(IPC.workspacesSwitch, folder),
  workspacesRemove: (folder: string): Promise<Workspace[]> =>
    ipcRenderer.invoke(IPC.workspacesRemove, folder),
  historyList: () => ipcRenderer.invoke(IPC.historyList),
  onHistoryChanged: (cb: () => void): (() => void) => {
    const listener = () => cb()
    ipcRenderer.on(IPC.historyChanged, listener)
    return () => {
      ipcRenderer.removeListener(IPC.historyChanged, listener)
    }
  },
  onHistoryFollowed: (cb: (changes: FinderChanges) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, changes: FinderChanges) => cb(changes)
    ipcRenderer.on(IPC.historyFollowed, listener)
    return () => {
      ipcRenderer.removeListener(IPC.historyFollowed, listener)
    }
  },
  libraryBrowse: (relativePath: string, view: string) =>
    ipcRenderer.invoke(IPC.libraryBrowse, relativePath, view),
  librarySearch: (query: string): Promise<LibrarySearchResult> =>
    ipcRenderer.invoke(IPC.librarySearch, query),
  libraryListProjects: () => ipcRenderer.invoke(IPC.libraryListProjects),
  libraryProjectContents: (): Promise<Record<string, ProjectContents>> =>
    ipcRenderer.invoke(IPC.libraryProjectContents),
  libraryCreateProject: (name: string) => ipcRenderer.invoke(IPC.libraryCreateProject, name),
  libraryRenameProject: (from: string, to: string) =>
    ipcRenderer.invoke(IPC.libraryRenameProject, from, to),
  libraryMergeProjects: (from: string, to: string) =>
    ipcRenderer.invoke(IPC.libraryMergeProjects, from, to),
  libraryDeleteProject: (name: string) => ipcRenderer.invoke(IPC.libraryDeleteProject, name),
  historyRename: (id: string, newBaseName: string) =>
    ipcRenderer.invoke(IPC.historyRename, id, newBaseName),
  historyGet: (id: string) => ipcRenderer.invoke(IPC.historyGet, id),
  historyUpdate: (id: string, patch: unknown) => ipcRenderer.invoke(IPC.historyUpdate, id, patch),
  historyDelete: (id: string) => ipcRenderer.invoke(IPC.historyDelete, id),
  historyRestore: (req: unknown) => ipcRenderer.invoke(IPC.historyRestore, req),
  historyReveal: (id: string) => ipcRenderer.invoke(IPC.historyReveal, id),
  historyRevealPath: (filePath: string) => ipcRenderer.invoke(IPC.historyRevealPath, filePath),
  historyRevealTrashed: (req: { originalPath: string; trashPath?: string }) =>
    ipcRenderer.invoke(IPC.historyRevealTrashed, req),
  historyCopy: (id: string) => ipcRenderer.invoke(IPC.historyCopy, id),
  historyImportImages: (items: unknown) => ipcRenderer.invoke(IPC.historyImportImages, items),
  getPathForFile: (file: File): string => {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return ''
    }
  },
  captureFullscreen: () => ipcRenderer.invoke(IPC.captureFullscreen),
  captureRegion: () => ipcRenderer.invoke(IPC.captureRegion),
  captureWindow: () => ipcRenderer.invoke(IPC.captureWindow),
  captureBarShow: () => ipcRenderer.invoke(IPC.captureBarShow),
  listWindows: () => ipcRenderer.invoke('capture:list-windows'),
  recordStart: (opts: unknown) => ipcRenderer.invoke(IPC.recordStart, opts),
  recordStop: (tempPath?: string) => ipcRenderer.invoke(IPC.recordStop, tempPath),
  recordStatus: () => ipcRenderer.invoke(IPC.recordStatus),
  recordTempPath: () => ipcRenderer.invoke('record:temp-path'),
  recordWriteAndFinalize: (base64: string) => ipcRenderer.invoke('record:write-and-finalize', base64),
  annotateOpen: (id: string) => ipcRenderer.invoke(IPC.annotateOpen, id),
  annotateSave: (id: string, dataUrl: string, opts?: { copy?: boolean }) =>
    ipcRenderer.invoke(IPC.annotateSave, id, dataUrl, opts),
  libraryShow: () => ipcRenderer.invoke(IPC.libraryShow),
  settingsShow: () => ipcRenderer.invoke(IPC.settingsShow),
  kitchenSinkShow: () => ipcRenderer.invoke(IPC.kitchenSinkShow),
  kitchenSinkToast: (message: string, withAction?: boolean) =>
    ipcRenderer.invoke(IPC.kitchenSinkToast, message, withAction),
  onboardingComplete: () => ipcRenderer.invoke(IPC.onboardingComplete),
  permissionsScreen: () => ipcRenderer.invoke(IPC.permissionsScreen),
  permissionsAccessibility: () => ipcRenderer.invoke(IPC.permissionsAccessibility),
  permissionsOpenScreen: () => ipcRenderer.invoke(IPC.permissionsOpenScreen),
  permissionsOpenAccessibility: () => ipcRenderer.invoke(IPC.permissionsOpenAccessibility),
  aiStatus: (): Promise<AiStatus> => ipcRenderer.invoke(IPC.aiStatus),
  aiConnectGemini: (key: string) => ipcRenderer.invoke(IPC.aiConnectGemini, key),
  aiDisconnectGemini: () => ipcRenderer.invoke(IPC.aiDisconnectGemini),
  aiConnectOpenAICompat: (key: string) => ipcRenderer.invoke(IPC.aiConnectOpenAICompat, key),
  aiDisconnectOpenAICompat: () => ipcRenderer.invoke(IPC.aiDisconnectOpenAICompat),
  aiSetProvider: (provider: string) => ipcRenderer.invoke(IPC.aiSetProvider, provider),
  organizeSuggest: (id: string) => ipcRenderer.invoke(IPC.organizeSuggest, id),
  organizeApply: (suggestion: unknown) => ipcRenderer.invoke(IPC.organizeApply, suggestion),
  organizeDismiss: () => ipcRenderer.invoke(IPC.organizeDismiss),
  organizeRevert: (snapshot: unknown) => ipcRenderer.invoke(IPC.organizeRevert, snapshot),
  organizeDescribeStyle: () => ipcRenderer.invoke(IPC.organizeDescribeStyle),
  libraryChatAsk: (message: string, history: unknown, preferredProvider?: string | null) =>
    ipcRenderer.invoke(IPC.libraryChatAsk, message, history, preferredProvider),
  libraryChatBootstrap: () => ipcRenderer.invoke(IPC.libraryChatBootstrap),
  libraryChatList: () => ipcRenderer.invoke(IPC.libraryChatList),
  libraryChatGet: (id: string) => ipcRenderer.invoke(IPC.libraryChatGet, id),
  libraryChatSave: (thread: unknown) => ipcRenderer.invoke(IPC.libraryChatSave, thread),
  libraryChatOpen: (id: string) => ipcRenderer.invoke(IPC.libraryChatOpen, id),
  libraryChatCreate: () => ipcRenderer.invoke(IPC.libraryChatCreate),
  libraryChatDelete: (id: string) => ipcRenderer.invoke(IPC.libraryChatDelete, id),
  onLibraryChatChanged: (cb: (threads: unknown) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, threads: unknown) => cb(threads)
    ipcRenderer.on(IPC.libraryChatChanged, listener)
    return () => {
      ipcRenderer.removeListener(IPC.libraryChatChanged, listener)
    }
  },
  toTidyGet: () => ipcRenderer.invoke(IPC.toTidyGet),
  toTidyDismiss: (id: string) => ipcRenderer.invoke(IPC.toTidyDismiss, id),
  toTidyNudge: () => ipcRenderer.invoke(IPC.toTidyNudge),
  toTidyRunNow: (ids: string[]) => ipcRenderer.invoke(IPC.toTidyRunNow, ids),
  toTidyCancel: (ids: string[]) => ipcRenderer.invoke(IPC.toTidyCancel, ids),
  onToTidyChanged: (cb: (snapshot: unknown) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: unknown) => cb(snapshot)
    ipcRenderer.on(IPC.toTidyChanged, listener)
    return () => {
      ipcRenderer.removeListener(IPC.toTidyChanged, listener)
    }
  },
  toastOpenAnnotate: (id: string) => ipcRenderer.invoke(IPC.toastOpenAnnotate, id),
  toastDismiss: () => ipcRenderer.invoke(IPC.toastDismiss),
  regionSelected: (region: unknown) => ipcRenderer.send(IPC.regionSelected, region),
  regionCancel: () => ipcRenderer.send(IPC.regionCancel),
  windowSelected: (sourceId: string) => ipcRenderer.invoke(IPC.windowSelected, sourceId),
  windowCancel: () => ipcRenderer.send(IPC.windowCancel),
  helperStatus: () => ipcRenderer.invoke(IPC.helperStatus),
  getRoutePayload: () => ipcRenderer.invoke(IPC.getRoutePayload),
  readFileDataUrl: (
    filePath: string,
    opts?: { allowDownload?: boolean; fullResolution?: boolean; asCover?: boolean }
  ) => ipcRenderer.invoke(IPC.fileReadDataUrl, filePath, opts),
  cloudStatus: (filePath: string) => ipcRenderer.invoke(IPC.fileCloudStatus, filePath),
  ensureLocal: (filePath: string) => ipcRenderer.invoke(IPC.fileEnsureLocal, filePath),
  quit: () => ipcRenderer.invoke(IPC.appQuit),
  onRecordRequestStop: (cb: () => void): (() => void) => {
    const listener = () => cb()
    ipcRenderer.on('record:request-stop', listener)
    return () => {
      ipcRenderer.removeListener('record:request-stop', listener)
    }
  },
  onRouteNavigate: (cb: (route: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, route: string) => cb(route)
    ipcRenderer.on('route:navigate', listener)
    return () => {
      ipcRenderer.removeListener('route:navigate', listener)
    }
  }
}

contextBridge.exposeInMainWorld('grabbit', api)

export type GrabbitApi = typeof api
