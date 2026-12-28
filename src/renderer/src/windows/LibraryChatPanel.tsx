import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent
} from 'react'
import type {
  CaptureRecord,
  LibraryChatAskResult,
  LibraryChatBootstrap,
  LibraryChatMessage,
  LibraryChatThread,
  LibraryChatThreadMessage,
  LibraryChatThreadSummary,
  MergeProjectSuggestion,
  MoveFileSuggestion,
  OrganizingStyleProvider,
  RenameFileSuggestion,
  TrashFileSuggestion
} from '../../../shared/types'
import { SoftDropdown, SoftDropdownRow } from '../design/SoftDropdown'
import {
  AppleFMIcon,
  ArrowUpIcon,
  GeminiIcon,
  MicIcon
} from '../design/Icons'
import { RabbitHopLoader } from '../design/RabbitHopLoader'
import {
  MergeSuggestionCard,
  MoveSuggestionCard,
  RenameSuggestionCard,
  sameProjectName,
  SuggestionKindIcon,
  TrashSuggestionCard,
  type SuggestionKind,
  type WithStatus
} from './ChatSuggestionCard'

type ThreadItem = {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  createdAt: number
  suggestions?: Array<WithStatus<MergeProjectSuggestion>>
  renames?: Array<WithStatus<RenameFileSuggestion>>
  moves?: Array<WithStatus<MoveFileSuggestion>>
  trashes?: Array<WithStatus<TrashFileSuggestion>>
}

/** Suggestions about one file, keyed by where they live on a thread item. */
type FileSuggestionKey = 'renames' | 'moves' | 'trashes'

function toThreadItems(messages: LibraryChatThreadMessage[]): ThreadItem[] {
  return messages.map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    createdAt: m.createdAt,
    suggestions: m.suggestions,
    renames: m.renames,
    moves: m.moves,
    trashes: m.trashes
  }))
}

function toPersistedMessages(items: ThreadItem[]): LibraryChatThreadMessage[] {
  return items.map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    createdAt: m.createdAt,
    ...(m.suggestions?.length ? { suggestions: m.suggestions } : {}),
    ...(m.renames?.length ? { renames: m.renames } : {}),
    ...(m.moves?.length ? { moves: m.moves } : {}),
    ...(m.trashes?.length ? { trashes: m.trashes } : {})
  }))
}

export type LibraryChatMergeNotice = {
  from: string
  into: string
  /** Capture ids follow the file path, so a merge changes them. */
  remaps: Array<{ fromId: string; toId: string }>
  token: number
}

export type LibraryChatRequest = {
  kind: 'new' | 'open'
  id?: string
  token: number
}

type ChatAiStatus = {
  geminiConnected: boolean
  appleFMAvailable: boolean
  provider: string
}

type SpeechRecognitionLike = {
  continuous: boolean
  interimResults: boolean
  lang: string
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: (() => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

const PREPROMPTS: Array<{ kind: SuggestionKind; label: string; prompt: string }> = [
  { kind: 'merge', label: 'Merge projects', prompt: 'Suggest projects to merge.' },
  {
    kind: 'rename',
    label: 'Rename files',
    prompt: 'Suggest better names for the files with the least clear names.'
  },
  {
    kind: 'move',
    label: 'Move files',
    prompt: 'Suggest files that belong in a different project.'
  },
  {
    kind: 'trash',
    label: 'Trash files',
    prompt: 'Suggest files I could move to the Trash.'
  }
]

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function providerLabel(provider: OrganizingStyleProvider): string {
  return provider === 'appleFM' ? 'Apple FM' : 'Gemini'
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as Window & {
    SpeechRecognition?: new () => SpeechRecognitionLike
    webkitSpeechRecognition?: new () => SpeechRecognitionLike
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/** Point suggestions at a file's new id after its path changed. */
function repointFile(items: ThreadItem[], fromId: string, toId: string): ThreadItem[] {
  if (fromId === toId) return items
  const file = <T extends { captureId: string }>(list?: T[]): T[] | undefined =>
    list?.map((s) => (s.captureId === fromId ? { ...s, captureId: toId } : s))
  const ids = (list: string[]): string[] => list.map((id) => (id === fromId ? toId : id))
  return items.map((item) => ({
    ...item,
    renames: file(item.renames),
    moves: file(item.moves),
    trashes: file(item.trashes),
    suggestions: item.suggestions?.map((s) => ({
      ...s,
      previewFromIds: ids(s.previewFromIds),
      previewIntoIds: ids(s.previewIntoIds)
    }))
  }))
}

export function LibraryChatPanel({
  entries,
  projects,
  lastMerged,
  onRequestMerge,
  onRenameFile,
  onMoveFile,
  onTrashFile,
  request,
  onThreadsChange,
  loadingChatIds,
  onLoadingChange,
  onReplyReady
}: {
  entries: CaptureRecord[]
  projects: string[]
  lastMerged: LibraryChatMergeNotice | null
  onRequestMerge: (from: string, into: string, as?: string) => void
  /** Renames the file and resolves with its new id and name, or null if it failed. */
  onRenameFile: (id: string, name: string) => Promise<{ id: string; name: string } | null>
  /** Moves the file into a project and resolves with its new id, or null if it failed. */
  onMoveFile: (id: string, project: string) => Promise<{ id: string; name: string } | null>
  onTrashFile: (id: string) => Promise<boolean>
  request?: LibraryChatRequest | null
  onThreadsChange?: (threads: LibraryChatThreadSummary[], activeId: string | null) => void
  loadingChatIds?: ReadonlySet<string>
  onLoadingChange?: (id: string, loading: boolean, threads?: LibraryChatThreadSummary[]) => void
  onReplyReady?: (id: string, threads?: LibraryChatThreadSummary[]) => void
}) {
  const [ready, setReady] = useState(false)
  const [chatId, setChatId] = useState(() => newId())
  const [chatCreatedAt, setChatCreatedAt] = useState(() => Date.now())
  const [thread, setThread] = useState<ThreadItem[]>([])
  const [history, setHistory] = useState<LibraryChatThreadSummary[]>([])
  const [draft, setDraft] = useState('')
  const [localPendingIds, setLocalPendingIds] = useState<Set<string>>(() => new Set())
  const pending = loadingChatIds ? loadingChatIds.has(chatId) : localPendingIds.has(chatId)
  const [model, setModel] = useState<OrganizingStyleProvider | null>(null)
  const [ai, setAi] = useState<ChatAiStatus | null>(null)
  const [listening, setListening] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const atBottomRef = useRef(true)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const handledMergeToken = useRef<number | null>(null)
  const handledRequestToken = useRef<number | null>(null)
  const onThreadsChangeRef = useRef(onThreadsChange)
  onThreadsChangeRef.current = onThreadsChange
  const onLoadingChangeRef = useRef(onLoadingChange)
  onLoadingChangeRef.current = onLoadingChange
  const onReplyReadyRef = useRef(onReplyReady)
  onReplyReadyRef.current = onReplyReady
  const initialRequestRef = useRef(request)
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null)
  const draftBeforeListen = useRef('')
  const skipPersist = useRef(true)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mountedRef = useRef(true)
  const inFlightLocalIdsRef = useRef<Set<string>>(new Set())
  const prevPendingRef = useRef<{ id: string; pending: boolean }>({ id: chatId, pending })
  const chatMetaRef = useRef({ id: chatId, createdAt: chatCreatedAt })
  chatMetaRef.current = { id: chatId, createdAt: chatCreatedAt }

  const setThreadLoading = (id: string, loading: boolean, threads?: LibraryChatThreadSummary[]) => {
    if (mountedRef.current) {
      setLocalPendingIds((prev) => {
        const has = prev.has(id)
        if (has === loading) return prev
        const next = new Set(prev)
        if (loading) next.add(id)
        else next.delete(id)
        return next
      })
    }
    onLoadingChangeRef.current?.(id, loading, threads)
  }

  const entriesById = new Map(entries.map((e) => [e.id, e]))
  const connectedModels: OrganizingStyleProvider[] = []
  if (ai?.appleFMAvailable) connectedModels.push('appleFM')
  if (ai?.geminiConnected) connectedModels.push('gemini')
  const isLanding = thread.length === 0 && !pending
  const activeModel =
    model && connectedModels.includes(model)
      ? model
      : connectedModels[0] ?? null

  const applyThread = (next: LibraryChatThread, summaries?: LibraryChatThreadSummary[]) => {
    skipPersist.current = true
    setChatId(next.id)
    setChatCreatedAt(next.createdAt)
    setThread(toThreadItems(next.messages))
    if (summaries) setHistory(summaries)
    setDraft('')
    setHistoryOpen(false)
  }

  const persistThreadItems = async (
    id: string,
    createdAt: number,
    items: ThreadItem[]
  ): Promise<{ thread?: LibraryChatThread; threads?: LibraryChatThreadSummary[] } | null> => {
    if (items.length === 0) return null
    const payload: LibraryChatThread = {
      id,
      title: 'New chat',
      createdAt,
      updatedAt: Date.now(),
      messages: toPersistedMessages(items)
    }
    try {
      const result = (await window.grabbit.libraryChatSave(payload)) as {
        ok: boolean
        thread?: LibraryChatThread
        threads?: LibraryChatThreadSummary[]
      }
      if (!result?.ok || !result.thread) return null
      return result
    } catch {
      /* ignore persistence errors */
      return null
    }
  }

  const persistThread = async (items: ThreadItem[]) => {
    const result = await persistThreadItems(
      chatMetaRef.current.id,
      chatMetaRef.current.createdAt,
      items
    )
    if (!result?.thread) return
    if (result.threads && mountedRef.current) setHistory(result.threads)
    if (mountedRef.current && result.thread.id !== chatMetaRef.current.id) {
      setChatId(result.thread.id)
      setChatCreatedAt(result.thread.createdAt)
    }
  }

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const boot = (await window.grabbit.libraryChatBootstrap()) as LibraryChatBootstrap
        if (cancelled) return
        setHistory(boot.threads ?? [])
        const req = initialRequestRef.current
        if (req) handledRequestToken.current = req.token
        if (req?.kind === 'open' && req.id) {
          const opened = (await window.grabbit.libraryChatOpen(req.id)) as {
            ok: boolean
            thread?: LibraryChatThread
            threads?: LibraryChatThreadSummary[]
          }
          if (cancelled) return
          if (opened?.ok && opened.thread) {
            applyThread(opened.thread, opened.threads ?? boot.threads)
          } else if (boot.active) {
            applyThread(boot.active, boot.threads)
          }
        } else if (req?.kind !== 'new' && boot.active) {
          applyThread(boot.active, boot.threads)
        } else {
          skipPersist.current = true
          const created = (await window.grabbit.libraryChatCreate()) as {
            ok: boolean
            thread?: LibraryChatThread
            threads?: LibraryChatThreadSummary[]
          }
          if (cancelled) return
          if (created?.ok && created.thread) {
            applyThread(created.thread, created.threads ?? boot.threads)
          }
        }
      } catch {
        /* start empty */
      } finally {
        if (!cancelled) setReady(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!ready) return
    if (skipPersist.current) {
      skipPersist.current = false
      return
    }
    if (thread.length === 0) return
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => {
      void persistThread(thread)
    }, 250)
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current)
    }
  }, [thread, ready])

  useEffect(() => {
    const unsubscribe = window.grabbit.onLibraryChatChanged?.((threads) => {
      if (Array.isArray(threads)) setHistory(threads as LibraryChatThreadSummary[])
    })
    return () => {
      unsubscribe?.()
    }
  }, [])

  useEffect(() => {
    if (!ready) return
    const saved = history.some((t) => t.id === chatId)
    onThreadsChangeRef.current?.(history, saved ? chatId : null)
  }, [ready, history, chatId])

  useEffect(() => {
    if (!ready || !request) return
    if (handledRequestToken.current === request.token) return
    handledRequestToken.current = request.token
    if (request.kind === 'new') {
      void startNewChat()
    } else if (request.kind === 'open' && request.id) {
      void openChat(request.id)
    }
  }, [ready, request])

  const threadRef = useRef(thread)
  threadRef.current = thread
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (saveTimer.current) clearTimeout(saveTimer.current)
      if (threadRef.current.length > 0 && !inFlightLocalIdsRef.current.has(chatMetaRef.current.id)) {
        void persistThread(threadRef.current)
      }
    }
  }, [])

  useEffect(() => {
    const prev = prevPendingRef.current
    prevPendingRef.current = { id: chatId, pending }
    if (!ready) return
    if (prev.id === chatId && prev.pending && !pending && !inFlightLocalIdsRef.current.has(chatId)) {
      void (async () => {
        try {
          const result = (await window.grabbit.libraryChatOpen(chatId)) as {
            ok: boolean
            thread?: LibraryChatThread
            threads?: LibraryChatThreadSummary[]
          }
          if (!mountedRef.current || chatMetaRef.current.id !== chatId) return
          if (result?.ok && result.thread) {
            applyThread(result.thread, result.threads)
          }
        } catch {
          /* ignore */
        }
      })()
    }
  }, [ready, chatId, pending])

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
    atBottomRef.current = true
    // Not on every thread change: accepting or dismissing a card should stay in place.
  }, [chatId, thread.length, pending])

  // The history shrinks as the input grows, so keep the latest message in view.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      if (atBottomRef.current) el.scrollTop = el.scrollHeight
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [isLanding])

  useEffect(() => {
    if (!ready) return
    inputRef.current?.focus()
  }, [ready, chatId])

  useEffect(() => {
    if (!pending) inputRef.current?.focus()
  }, [pending, thread.length])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const status = (await window.grabbit.aiStatus()) as ChatAiStatus
        if (cancelled) return
        setAi(status)
        const available: OrganizingStyleProvider[] = []
        if (status.appleFMAvailable) available.push('appleFM')
        if (status.geminiConnected) available.push('gemini')
        const preferred =
          status.provider === 'appleFM' || status.provider === 'gemini'
            ? (status.provider as OrganizingStyleProvider)
            : null
        setModel(preferred && available.includes(preferred) ? preferred : available[0] ?? null)
      } catch {
        if (!cancelled) setAi(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop()
      } catch {
        /* ignore */
      }
    }
  }, [])

  useEffect(() => {
    if (!historyOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHistoryOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [historyOpen])

  useEffect(() => {
    if (!lastMerged) return
    if (handledMergeToken.current === lastMerged.token) return
    handledMergeToken.current = lastMerged.token
    const { from, into, remaps } = lastMerged
    setThread((prev) => {
      const repointed = remaps.reduce((items, m) => repointFile(items, m.fromId, m.toId), prev)
      const next = repointed.map((item) => {
        if (!item.suggestions?.length && !item.moves?.length) return item
        return {
          ...item,
          // The merged folder is gone, so waiting moves follow it to the new one.
          moves: item.moves?.map((m) =>
            m.status !== 'pending'
              ? m
              : {
                  ...m,
                  from: sameProjectName(m.from, from) ? into : m.from,
                  to: sameProjectName(m.to, from) ? into : m.to
                }
          ),
          suggestions: item.suggestions?.map((s) => {
            if (s.status !== 'pending') return s
            const pair = [s.from, s.into]
            const removedInPair = pair.some((p) => sameProjectName(p, from))
            const resultInPair = pair.some((p) => sameProjectName(p, into))
            const resultIsName = sameProjectName(s.name || s.into, into)
            if (removedInPair && (resultInPair || resultIsName)) {
              return { ...s, status: 'accepted' as const, name: s.name || into }
            }
            return s
          })
        }
      })
      return [
        ...next,
        {
          id: newId(),
          role: 'system',
          content: `Merged “${from}” into “${into}”.`,
          createdAt: Date.now()
        }
      ]
    })
  }, [lastMerged])

  const historyForAsk = (): LibraryChatMessage[] =>
    thread
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({
        role: m.role as 'user' | 'assistant',
        // Include the names, so "make the second one shorter" has something to refer to.
        content: [
          m.content,
          ...(m.renames ?? []).map((r) => `"${r.currentName}" → "${r.name}" (${r.status})`),
          ...(m.moves ?? []).map((r) => `Move "${r.fileName}" to ${r.to} (${r.status})`),
          ...(m.trashes ?? []).map((r) => `Trash "${r.fileName}" (${r.status})`)
        ].join('\n')
      }))

  const startNewChat = async () => {
    if (listening) stopListening()
    if (thread.length === 0 && !pending) {
      inputRef.current?.focus()
      return
    }
    if (saveTimer.current) clearTimeout(saveTimer.current)
    if (thread.length > 0 && !inFlightLocalIdsRef.current.has(chatMetaRef.current.id)) {
      await persistThread(thread)
    }
    try {
      const created = (await window.grabbit.libraryChatCreate()) as {
        ok: boolean
        thread?: LibraryChatThread
        threads?: LibraryChatThreadSummary[]
      }
      if (created?.ok && created.thread) {
        applyThread(created.thread, created.threads)
        return
      }
    } catch {
      /* fall through */
    }
    skipPersist.current = true
    setChatId(newId())
    setChatCreatedAt(Date.now())
    setThread([])
    setDraft('')
  }

  const openChat = async (id: string) => {
    if (id === chatId) return
    if (listening) stopListening()
    if (saveTimer.current) clearTimeout(saveTimer.current)
    if (thread.length > 0 && !inFlightLocalIdsRef.current.has(chatMetaRef.current.id)) {
      await persistThread(thread)
    }
    try {
      const result = (await window.grabbit.libraryChatOpen(id)) as {
        ok: boolean
        thread?: LibraryChatThread
        threads?: LibraryChatThreadSummary[]
      }
      if (result?.ok && result.thread) {
        applyThread(result.thread, result.threads)
      }
    } catch {
      /* ignore */
    }
  }

  const send = async (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || pending) return
    if (listening) stopListening()
    if (saveTimer.current) clearTimeout(saveTimer.current)
    const prior = historyForAsk()
    const targetId = chatMetaRef.current.id
    const targetCreatedAt = chatMetaRef.current.createdAt
    setDraft('')
    const userItem: ThreadItem = {
      id: newId(),
      role: 'user',
      content: trimmed,
      createdAt: Date.now()
    }
    const baseItems = [...threadRef.current, userItem]
    skipPersist.current = true
    setThread(baseItems)

    let effectiveId = targetId
    let effectiveCreatedAt = targetCreatedAt
    inFlightLocalIdsRef.current.add(effectiveId)
    setThreadLoading(effectiveId, true)

    try {
      const savedUser = await persistThreadItems(targetId, targetCreatedAt, baseItems)
      if (savedUser?.thread) {
        effectiveId = savedUser.thread.id
        effectiveCreatedAt = savedUser.thread.createdAt
        if (effectiveId !== targetId) {
          inFlightLocalIdsRef.current.delete(targetId)
          inFlightLocalIdsRef.current.add(effectiveId)
          setThreadLoading(targetId, false)
          setThreadLoading(effectiveId, true, savedUser.threads)
          if (mountedRef.current && chatMetaRef.current.id === targetId) {
            setChatId(effectiveId)
            setChatCreatedAt(effectiveCreatedAt)
          }
        } else if (savedUser.threads) {
          setThreadLoading(effectiveId, true, savedUser.threads)
        }
        if (mountedRef.current && savedUser.threads) {
          setHistory(savedUser.threads)
        }
      }

      let replyItem: ThreadItem
      try {
        const result = (await window.grabbit.libraryChatAsk(
          trimmed,
          prior,
          activeModel
        )) as LibraryChatAskResult
        if (!result?.ok) {
          replyItem = {
            id: newId(),
            role: 'assistant',
            content: result?.error || 'Something went wrong.',
            createdAt: Date.now()
          }
        } else {
          replyItem = {
            id: newId(),
            role: 'assistant',
            content: result.reply,
            createdAt: Date.now(),
            suggestions: (result.suggestions ?? []).map((s) => ({
              ...s,
              status: 'pending' as const
            })),
            renames: (result.renames ?? []).map((r) => ({ ...r, status: 'pending' as const })),
            moves: (result.moves ?? []).map((m) => ({ ...m, status: 'pending' as const })),
            trashes: (result.trashes ?? []).map((t) => ({ ...t, status: 'pending' as const }))
          }
        }
      } catch (err) {
        replyItem = {
          id: newId(),
          role: 'assistant',
          content: err instanceof Error ? err.message : 'Something went wrong.',
          createdAt: Date.now()
        }
      }

      const finalItems = [...baseItems, replyItem]
      if (mountedRef.current && chatMetaRef.current.id === effectiveId) {
        skipPersist.current = true
        setThread(finalItems)
      }
      const savedReply = await persistThreadItems(effectiveId, effectiveCreatedAt, finalItems)
      if (mountedRef.current && savedReply?.threads) {
        setHistory(savedReply.threads)
      }
      onReplyReadyRef.current?.(effectiveId, savedReply?.threads)
    } finally {
      inFlightLocalIdsRef.current.delete(effectiveId)
      setThreadLoading(effectiveId, false)
    }
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    void send(draft)
  }

  const onKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void send(draft)
    }
  }

  const updateMerge = (id: string, patch: Partial<WithStatus<MergeProjectSuggestion>>) => {
    setThread((prev) =>
      prev.map((item) =>
        item.suggestions
          ? {
              ...item,
              suggestions: item.suggestions.map((s) => (s.id === id ? { ...s, ...patch } : s))
            }
          : item
      )
    )
  }

  const updateFileSuggestion = <K extends FileSuggestionKey>(
    key: K,
    id: string,
    patch: Partial<NonNullable<ThreadItem[K]>[number]>
  ) => {
    setThread((prev) =>
      prev.map((item) => {
        const list = item[key]
        if (!list) return item
        return { ...item, [key]: list.map((s) => (s.id === id ? { ...s, ...patch } : s)) }
      })
    )
  }

  const acceptRename = async (suggestion: RenameFileSuggestion): Promise<boolean> => {
    const res = await onRenameFile(suggestion.captureId, suggestion.name)
    if (!res) return false
    updateFileSuggestion('renames', suggestion.id, { status: 'accepted', name: res.name })
    setThread((prev) =>
      repointFile(prev, suggestion.captureId, res.id).map((item) => ({
        ...item,
        // Other offers for this file should show its new name.
        renames: item.renames?.map((r) =>
          r.captureId === res.id && r.status === 'pending' ? { ...r, currentName: res.name } : r
        ),
        moves: item.moves?.map((m) =>
          m.captureId === res.id && m.status === 'pending' ? { ...m, fileName: res.name } : m
        ),
        trashes: item.trashes?.map((t) =>
          t.captureId === res.id && t.status === 'pending' ? { ...t, fileName: res.name } : t
        )
      }))
    )
    return true
  }

  const acceptMove = async (suggestion: MoveFileSuggestion): Promise<boolean> => {
    const res = await onMoveFile(suggestion.captureId, suggestion.to)
    if (!res) return false
    updateFileSuggestion('moves', suggestion.id, { status: 'accepted' })
    setThread((prev) =>
      repointFile(prev, suggestion.captureId, res.id).map((item) => ({
        ...item,
        moves: item.moves?.map((m) =>
          m.captureId === res.id && m.status === 'pending' ? { ...m, from: suggestion.to } : m
        )
      }))
    )
    return true
  }

  const acceptTrash = async (suggestion: TrashFileSuggestion): Promise<boolean> => {
    if (!(await onTrashFile(suggestion.captureId))) return false
    updateFileSuggestion('trashes', suggestion.id, { status: 'accepted' })
    return true
  }

  const stopListening = () => {
    try {
      recognitionRef.current?.stop()
    } catch {
      /* ignore */
    }
    recognitionRef.current = null
    setListening(false)
  }

  const toggleListening = () => {
    if (listening) {
      stopListening()
      return
    }
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) return
    const recognition = new Ctor()
    recognition.continuous = true
    recognition.interimResults = true
    recognition.lang = navigator.language || 'en-US'
    draftBeforeListen.current = draft.trim() ? `${draft.trim()} ` : ''
    recognition.onresult = (event) => {
      let transcript = ''
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i]?.[0]?.transcript ?? ''
      }
      setDraft(`${draftBeforeListen.current}${transcript}`)
    }
    recognition.onerror = () => {
      recognitionRef.current = null
      setListening(false)
    }
    recognition.onend = () => {
      recognitionRef.current = null
      setListening(false)
    }
    recognitionRef.current = recognition
    try {
      recognition.start()
      setListening(true)
    } catch {
      recognitionRef.current = null
      setListening(false)
    }
  }

  const speechAvailable = Boolean(getSpeechRecognitionCtor())
  const canSend = Boolean(draft.trim()) && !pending

  const composer = (
    <div className="library-chat__composer">
      <form className="library-chat__box" onSubmit={onSubmit}>
        <textarea
          ref={inputRef}
          className="library-chat__box-input titlebar-no-drag"
          rows={1}
          value={draft}
          disabled={pending || !ready}
          placeholder="Ask about your library…"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="library-chat__box-bar">
          <div className="library-chat__box-spacer" />
          <div className="library-chat__box-actions">
            {connectedModels.length > 0 ? (
              <SoftDropdown
                className="library-chat__model"
                size="sm"
                align="trailing"
                value={
                  <span className="library-chat__model-value">
                    {activeModel === 'appleFM' ? <AppleFMIcon size={13} /> : <GeminiIcon size={13} />}
                    <span>{activeModel ? providerLabel(activeModel) : 'Model'}</span>
                  </span>
                }
                title="Model"
              >
                {({ close }) =>
                  connectedModels.map((id) => (
                    <SoftDropdownRow
                      key={id}
                      title={providerLabel(id)}
                      icon={id === 'appleFM' ? <AppleFMIcon size={13} /> : <GeminiIcon size={13} />}
                      isSelected={activeModel === id}
                      onSelect={() => setModel(id)}
                      onRequestClose={close}
                    />
                  ))
                }
              </SoftDropdown>
            ) : (
              <span className="library-chat__model-empty" title="Connect a model in Settings">
                No model
              </span>
            )}
            <button
              type="button"
              className={`library-chat__icon-btn${listening ? ' is-on' : ''}`}
              disabled={pending || !speechAvailable || !ready}
              title={speechAvailable ? (listening ? 'Stop listening' : 'Dictate') : 'Dictation unavailable'}
              aria-label={listening ? 'Stop listening' : 'Dictate'}
              aria-pressed={listening}
              onClick={toggleListening}
            >
              <MicIcon on={listening} size={15} />
            </button>
            <button
              type="submit"
              className="library-chat__send"
              disabled={!canSend || !ready}
              title="Send"
              aria-label="Send"
            >
              <ArrowUpIcon size={15} />
            </button>
          </div>
        </div>
      </form>
      {isLanding ? (
        <div className="library-chat__prev titlebar-no-drag">
          <button
            type="button"
            className="btn ghost library-chat__prev-btn"
            disabled={!ready}
            aria-haspopup="dialog"
            onClick={() => setHistoryOpen(true)}
          >
            Show previous chats
          </button>
        </div>
      ) : null}
    </div>
  )

  const historyModal = historyOpen ? (
    <div
      className="modal-backdrop titlebar-no-drag"
      onMouseDown={() => setHistoryOpen(false)}
      role="presentation"
    >
      <div
        className="modal-card library-chat__history-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="library-chat-history-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h3 id="library-chat-history-title">Previous chats</h3>
        {history.length === 0 ? (
          <p className="library-chat__history-empty">No saved chats yet</p>
        ) : (
          <ul className="library-chat__history-list">
            {history.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={`library-chat__history-item${item.id === chatId ? ' is-current' : ''}`}
                  onClick={() => void openChat(item.id)}
                >
                  <span className="library-chat__history-item-title">
                    {(item.title || '').trim().replace(/[.]+$/, '') || 'New chat'}
                  </span>
                  {item.preview && item.preview !== item.title ? (
                    <span className="library-chat__history-item-preview">{item.preview}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={() => setHistoryOpen(false)}>
            Close
          </button>
        </div>
      </div>
    </div>
  ) : null

  if (isLanding) {
    return (
      <div className="library-chat is-landing">
        <div className="library-chat__landing">
          <h1 className="library-chat__landing-title">What should we tidy?</h1>
          <div className="library-chat__preprompts">
            {PREPROMPTS.map((p) => (
              <button
                key={p.kind}
                type="button"
                className="library-chat__preprompt"
                disabled={pending || !ready}
                onClick={() => void send(p.prompt)}
              >
                <SuggestionKindIcon kind={p.kind} />
                {p.label}
              </button>
            ))}
          </div>
          {composer}
        </div>
        {historyModal}
      </div>
    )
  }

  return (
    <div className="library-chat">
      <div
        className="library-chat__scroll"
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget
          atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8
        }}
      >
        <div className="library-chat__messages">
          {thread.map((item) => (
            <div key={item.id} className={`library-chat__bubble is-${item.role}`}>
              <div className="library-chat__text">{item.content}</div>
              {item.suggestions?.map((s) => (
                <MergeSuggestionCard
                  key={s.id}
                  suggestion={s}
                  entries={entries}
                  entriesById={entriesById}
                  projects={projects}
                  onAccept={() => {
                    const resultName = s.name || s.into
                    if (sameProjectName(resultName, s.from)) {
                      onRequestMerge(s.into, s.from)
                      return
                    }
                    if (sameProjectName(resultName, s.into)) {
                      onRequestMerge(s.from, s.into)
                      return
                    }
                    onRequestMerge(s.from, s.into, resultName)
                  }}
                  onDismiss={() => updateMerge(s.id, { status: 'dismissed' })}
                  onRename={(name) => updateMerge(s.id, { name })}
                />
              ))}
              {item.renames?.map((r) => (
                <RenameSuggestionCard
                  key={r.id}
                  suggestion={r}
                  entry={entriesById.get(r.captureId)}
                  onAccept={() => acceptRename(r)}
                  onDismiss={() => updateFileSuggestion('renames', r.id, { status: 'dismissed' })}
                />
              ))}
              {item.moves?.map((m) => (
                <MoveSuggestionCard
                  key={m.id}
                  suggestion={m}
                  entry={entriesById.get(m.captureId)}
                  projects={projects}
                  onAccept={() => acceptMove(m)}
                  onDismiss={() => updateFileSuggestion('moves', m.id, { status: 'dismissed' })}
                />
              ))}
              {item.trashes?.map((t) => (
                <TrashSuggestionCard
                  key={t.id}
                  suggestion={t}
                  entry={entriesById.get(t.captureId)}
                  onAccept={() => acceptTrash(t)}
                  onDismiss={() => updateFileSuggestion('trashes', t.id, { status: 'dismissed' })}
                />
              ))}
            </div>
          ))}
          {pending ? (
            <div className="library-chat__bubble is-assistant is-pending">
              <RabbitHopLoader size="compact" isAnimating />
              <span>Thinking…</span>
            </div>
          ) : null}
        </div>
      </div>

      {composer}
    </div>
  )
}
