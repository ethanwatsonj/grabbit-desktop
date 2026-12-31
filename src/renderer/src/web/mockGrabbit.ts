import { keyHint } from '../../../shared/keyHint'
import { lastChatActivity } from '../../../shared/libraryChatActivity'
import { searchCaptures } from '../../../shared/librarySearch'
import { needsTidying } from '../../../shared/needsTidying'
import { DEFAULT_SHORTCUTS, mergeShortcuts } from '../../../shared/shortcuts'
import {
  OPENAI_COMPAT_DEFAULTS,
  type AnnotatePayload,
  type AppSettings,
  type CaptureLocationSnapshot,
  type CaptureRecord,
  type DeleteCaptureResult,
  type ImageContents,
  type ImportImageInput,
  type LibraryBrowseResult,
  type LibraryChatAskResult,
  type LibraryChatBootstrap,
  type LibraryChatThread,
  type LibraryChatThreadSummary,
  type LibraryFolderEntry,
  type LibraryPrimaryView,
  type OrganizeApplyResult,
  type OrganizeProvider,
  type OrganizeSuggestion,
  type ReadFileDataUrlResult,
  type RendererRoute,
  type RestoreCaptureRequest,
  type ToastPayload,
  type ToTidyDraft,
  type ToTidySnapshot,
  type Workspace
} from '../../../shared/types'

const MOCK_ROOT = '/Users/demo/Pictures/Grabbit'

function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`
}

function makeDashboardSvg(accent: string, title: string, subtitle: string): string {
  return svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="780" viewBox="0 0 1200 780">
  <rect width="1200" height="780" fill="#f6f7f9"/>
  <rect width="240" height="780" fill="#eceef2"/>
  <circle cx="32" cy="28" r="6" fill="#ff5f57"/>
  <circle cx="52" cy="28" r="6" fill="#febc2e"/>
  <circle cx="72" cy="28" r="6" fill="#28c840"/>
  <rect x="24" y="68" width="160" height="14" rx="7" fill="#c7cdd8"/>
  <rect x="24" y="108" width="192" height="32" rx="8" fill="#ffffff"/>
  <rect x="24" y="152" width="140" height="12" rx="6" fill="#d3d8e0"/>
  <rect x="24" y="182" width="164" height="12" rx="6" fill="#d3d8e0"/>
  <rect x="24" y="212" width="126" height="12" rx="6" fill="#d3d8e0"/>
  <text x="284" y="76" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="28" font-weight="600" fill="#18181b">${title}</text>
  <text x="284" y="106" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="16" fill="#71717a">${subtitle}</text>
  <rect x="284" y="138" width="276" height="148" rx="14" fill="#ffffff" stroke="#e4e4e7"/>
  <rect x="308" y="164" width="90" height="12" rx="6" fill="#d4d4d8"/>
  <text x="308" y="220" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="38" font-weight="700" fill="#18181b">24.8k</text>
  <rect x="308" y="242" width="72" height="22" rx="11" fill="${accent}" fill-opacity="0.18"/>
  <rect x="584" y="138" width="276" height="148" rx="14" fill="#ffffff" stroke="#e4e4e7"/>
  <rect x="608" y="164" width="110" height="12" rx="6" fill="#d4d4d8"/>
  <text x="608" y="220" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="38" font-weight="700" fill="#18181b">94.2%</text>
  <rect x="884" y="138" width="276" height="148" rx="14" fill="#ffffff" stroke="#e4e4e7"/>
  <rect x="908" y="164" width="84" height="12" rx="6" fill="#d4d4d8"/>
  <text x="908" y="220" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="38" font-weight="700" fill="#18181b">1.4s</text>
  <rect x="284" y="314" width="876" height="416" rx="16" fill="#ffffff" stroke="#e4e4e7"/>
  <polyline points="324,620 424,540 524,570 624,440 724,476 824,388 924,420 1024,356 1118,392" fill="none" stroke="${accent}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="824" cy="388" r="8" fill="${accent}"/>
  <circle cx="1024" cy="356" r="8" fill="${accent}"/>
  <line x1="324" y1="650" x2="1118" y2="650" stroke="#e4e4e7" stroke-width="2"/>
</svg>`)
}

function makeCodeSvg(): string {
  return svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="700" viewBox="0 0 1120 700">
  <rect width="1120" height="700" fill="#16181d"/>
  <rect width="1120" height="44" fill="#1f2229"/>
  <circle cx="24" cy="22" r="6" fill="#ff5f57"/>
  <circle cx="44" cy="22" r="6" fill="#febc2e"/>
  <circle cx="64" cy="22" r="6" fill="#28c840"/>
  <text x="98" y="27" font-family="ui-monospace, SFMono-Regular, monospace" font-size="13" fill="#9ca3af">useLibrarySelection.ts</text>
  <g font-family="ui-monospace, SFMono-Regular, monospace" font-size="18">
    <text x="44" y="106" fill="#4b5563">01</text><text x="92" y="106" fill="#c084fc">export function</text><text x="272" y="106" fill="#60a5fa"> resolveNextSelection</text><text x="518" y="106" fill="#e5e7eb">(ids: string[]) {</text>
    <text x="44" y="148" fill="#4b5563">02</text><text x="116" y="148" fill="#c084fc">const</text><text x="180" y="148" fill="#e5e7eb"> next = </text><text x="268" y="148" fill="#c084fc">new</text><text x="312" y="148" fill="#34d399"> Set</text><text x="356" y="148" fill="#e5e7eb">(ids)</text>
    <text x="44" y="190" fill="#4b5563">03</text><text x="116" y="190" fill="#c084fc">if</text><text x="148" y="190" fill="#e5e7eb"> (next.size === </text><text x="330" y="190" fill="#fbbf24">0</text><text x="342" y="190" fill="#e5e7eb">) </text><text x="364" y="190" fill="#c084fc">return null</text>
    <text x="44" y="232" fill="#4b5563">04</text><text x="116" y="232" fill="#6b7280">// Keep anchor stable during keyboard range select</text>
    <text x="44" y="274" fill="#4b5563">05</text><text x="116" y="274" fill="#c084fc">return</text><text x="192" y="274" fill="#e5e7eb"> {</text>
    <text x="44" y="316" fill="#4b5563">06</text><text x="140" y="316" fill="#93c5fd">anchor</text><text x="208" y="316" fill="#e5e7eb">: ids[</text><text x="274" y="316" fill="#fbbf24">0</text><text x="286" y="316" fill="#e5e7eb">],</text>
    <text x="44" y="358" fill="#4b5563">07</text><text x="140" y="358" fill="#93c5fd">items</text><text x="196" y="358" fill="#e5e7eb">: Array.from(next)</text>
    <text x="44" y="400" fill="#4b5563">08</text><text x="116" y="400" fill="#e5e7eb">}</text>
    <text x="44" y="442" fill="#4b5563">09</text><text x="92" y="442" fill="#e5e7eb">}</text>
  </g>
</svg>`)
}

function makePosterSvg(bg1: string, bg2: string, label: string, sub: string): string {
  return svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1080" viewBox="0 0 900 1080">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${bg1}"/>
      <stop offset="100%" stop-color="${bg2}"/>
    </linearGradient>
  </defs>
  <rect width="900" height="1080" fill="url(#g)"/>
  <circle cx="450" cy="430" r="220" fill="#ffffff" fill-opacity="0.22"/>
  <circle cx="520" cy="390" r="140" fill="#ffffff" fill-opacity="0.18"/>
  <rect x="88" y="760" width="724" height="220" rx="28" fill="#111827" fill-opacity="0.34"/>
  <text x="136" y="848" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="48" font-weight="700" fill="#ffffff">${label}</text>
  <text x="136" y="906" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="24" fill="#ffffff" fill-opacity="0.86">${sub}</text>
</svg>`)
}

function makePricingSvg(): string {
  return svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="760" viewBox="0 0 1280 760">
  <rect width="1280" height="760" fill="#ffffff"/>
  <text x="640" y="102" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="42" font-weight="700" fill="#111827">Simple pricing for teams</text>
  <text x="640" y="142" text-anchor="middle" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="18" fill="#6b7280">Start free, upgrade when your capture library grows.</text>
  <rect x="110" y="200" width="320" height="460" rx="20" fill="#f9fafb" stroke="#e5e7eb"/>
  <text x="148" y="262" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="22" font-weight="600" fill="#111827">Starter</text>
  <text x="148" y="330" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="52" font-weight="700" fill="#111827">$0</text>
  <rect x="148" y="382" width="210" height="12" rx="6" fill="#d1d5db"/>
  <rect x="148" y="416" width="180" height="12" rx="6" fill="#d1d5db"/>
  <rect x="148" y="450" width="224" height="12" rx="6" fill="#d1d5db"/>
  <rect x="148" y="572" width="244" height="48" rx="12" fill="#e5e7eb"/>

  <rect x="480" y="180" width="320" height="500" rx="20" fill="#eff6ff" stroke="#3b82f6" stroke-width="2.5"/>
  <text x="518" y="246" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="22" font-weight="600" fill="#1d4ed8">Pro</text>
  <text x="518" y="318" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="52" font-weight="700" fill="#111827">$12</text>
  <rect x="518" y="376" width="224" height="12" rx="6" fill="#93c5fd"/>
  <rect x="518" y="410" width="196" height="12" rx="6" fill="#93c5fd"/>
  <rect x="518" y="444" width="232" height="12" rx="6" fill="#93c5fd"/>
  <rect x="518" y="584" width="244" height="48" rx="12" fill="#2563eb"/>

  <rect x="850" y="200" width="320" height="460" rx="20" fill="#f9fafb" stroke="#e5e7eb"/>
  <text x="888" y="262" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="22" font-weight="600" fill="#111827">Team</text>
  <text x="888" y="330" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="52" font-weight="700" fill="#111827">$29</text>
  <rect x="888" y="382" width="210" height="12" rx="6" fill="#d1d5db"/>
  <rect x="888" y="416" width="180" height="12" rx="6" fill="#d1d5db"/>
  <rect x="888" y="450" width="224" height="12" rx="6" fill="#d1d5db"/>
  <rect x="888" y="572" width="244" height="48" rx="12" fill="#111827"/>
</svg>`)
}

function makeWireframeSvg(title: string): string {
  return svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" width="1040" height="680" viewBox="0 0 1040 680">
  <rect width="1040" height="680" fill="#fafaf9"/>
  <rect x="64" y="56" width="912" height="568" rx="18" fill="#ffffff" stroke="#d6d3d1" stroke-dasharray="10 8" stroke-width="2"/>
  <rect x="112" y="108" width="260" height="24" rx="6" fill="#e7e5e4"/>
  <text x="112" y="176" font-family="-apple-system, BlinkMacSystemFont, sans-serif" font-size="30" font-weight="600" fill="#292524">${title}</text>
  <rect x="112" y="224" width="390" height="330" rx="14" fill="#f5f5f4" stroke="#d6d3d1"/>
  <rect x="534" y="224" width="390" height="150" rx="14" fill="#f5f5f4" stroke="#d6d3d1"/>
  <rect x="534" y="404" width="390" height="150" rx="14" fill="#f5f5f4" stroke="#d6d3d1"/>
  <line x1="112" y1="224" x2="502" y2="554" stroke="#e7e5e4" stroke-width="2"/>
  <line x1="502" y1="224" x2="112" y2="554" stroke="#e7e5e4" stroke-width="2"/>
</svg>`)
}

function sameCI(a: string, b: string): boolean {
  return a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0
}

function extOf(filePath: string): string {
  const dot = filePath.lastIndexOf('.')
  return dot >= 0 ? filePath.slice(dot) : '.png'
}

function buildPath(projectTag: string | undefined, displayName: string, ext: string): string {
  const safeName = displayName.trim() || 'Untitled'
  return projectTag
    ? `${MOCK_ROOT}/${projectTag}/${safeName}${ext}`
    : `${MOCK_ROOT}/${safeName}${ext}`
}

function currentHashRoute(): RendererRoute {
  const hash = window.location.hash.replace(/^#\/?/, '') || 'library'
  return hash as RendererRoute
}

function summarizeThread(thread: LibraryChatThread): LibraryChatThreadSummary {
  const first = thread.messages.find((m) => m.role === 'user' || m.role === 'assistant')
  const preview = first ? first.content.trim().replace(/\s+/g, ' ').slice(0, 80) : ''
  return {
    id: thread.id,
    title: thread.title,
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    preview
  }
}

interface MockState {
  settings: AppSettings
  geminiConnected: boolean
  geminiKeyHint: string | null
  openAICompatConnected: boolean
  openAICompatKeyHint: string | null
  appleFMAvailable: boolean
  captures: CaptureRecord[]
  projects: string[]
  fileUrls: Map<string, string>
  drafts: Map<string, ToTidyDraft>
  dismissedDraftIds: Set<string>
  chats: LibraryChatThread[]
  activeChatId: string | null
  routePayloads: Partial<Record<RendererRoute, unknown>>
  isWorking: boolean
}

function createInitialState(): MockState {
  const now = Date.now()
  const hour = 3600 * 1000
  const day = 24 * hour

  const imgAnalytics = makeDashboardSvg('#0870b5', 'Retention Overview', 'Last 30 days · Product telemetry')
  const imgBilling = makePricingSvg()
  const imgCode = makeCodeSvg()
  const imgPoster = makePosterSvg('#fb923c', '#f43f5e', 'Autumn Launch', 'Hero exploration · v3')
  const imgMobile = makePosterSvg('#0ea5e9', '#6366f1', 'iOS Capture Sheet', 'Quick tag and share flow')
  const imgWire = makeWireframeSvg('Onboarding Split Layout')
  const imgRevenue = makeDashboardSvg('#16a34a', 'Workspace Usage', 'Weekly active teams')
  const imgToast = makePosterSvg('#14b8a6', '#0f766e', 'Saved to Grabbit', 'Click to annotate')
  const imgDockCrop = svgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" width="320" height="168" viewBox="0 0 320 168">
  <rect width="320" height="168" fill="#c7c9cc"/>
  <rect x="-18" y="16" width="356" height="136" rx="28" fill="#a8abb0" fill-opacity="0.72" stroke="#ffffff" stroke-opacity="0.45"/>
  <rect x="-46" y="34" width="96" height="96" rx="22" fill="#18181b"/>
  <rect x="64" y="34" width="96" height="96" rx="22" fill="#2563eb"/>
  <rect x="92" y="54" width="40" height="56" rx="8" fill="#93c5fd" fill-opacity="0.8"/>
  <rect x="174" y="34" width="96" height="96" rx="22" fill="#9bcaf6"/>
  <circle cx="222" cy="82" r="24" fill="#171717"/>
  <circle cx="222" cy="141" r="4" fill="#171717" fill-opacity="0.7"/>
  <rect x="284" y="34" width="96" height="96" rx="22" fill="#e4e4e7"/>
</svg>`)

  const captures: CaptureRecord[] = [
    {
      id: 'cap-1',
      kind: 'screenshot',
      path: `${MOCK_ROOT}/Screenshot 2026-12-17 at 2.10.04 PM.png`,
      createdAt: new Date(now - 12 * 60 * 1000).toISOString(),
      customTags: [],
      displayName: 'Screenshot 2026-12-17 at 2.10.04 PM',
      windowSignature: { appName: 'Safari', windowTitle: 'Pricing — Grabbit' }
    },
    {
      id: 'cap-2',
      kind: 'screenshot',
      path: `${MOCK_ROOT}/Grabbit 2026-12-17 13-42-19.png`,
      createdAt: new Date(now - 45 * 60 * 1000).toISOString(),
      customTags: [],
      displayName: 'Grabbit 2026-12-17 13-42-19',
      windowSignature: { appName: 'Cursor', windowTitle: 'useLibrarySelection.ts' }
    },
    {
      id: 'cap-3',
      kind: 'screenshot',
      path: `${MOCK_ROOT}/Screenshot 2026-12-17 at 11.18.00 AM.png`,
      createdAt: new Date(now - 3 * hour).toISOString(),
      customTags: [],
      displayName: 'Screenshot 2026-12-17 at 11.18.00 AM',
      windowSignature: { appName: 'Figma', windowTitle: 'Onboarding v2' }
    },
    {
      id: 'cap-4',
      kind: 'screenshot',
      path: `${MOCK_ROOT}/Grabbit/Retention overview.png`,
      createdAt: new Date(now - 6 * hour).toISOString(),
      projectTag: 'Grabbit',
      customTags: ['metrics'],
      displayName: 'Retention overview',
      windowSignature: { appName: 'Arc', windowTitle: 'PostHog' }
    },
    {
      id: 'cap-5',
      kind: 'screenshot',
      path: `${MOCK_ROOT}/Grabbit/Workspace usage chart.png`,
      createdAt: new Date(now - day - 2 * hour).toISOString(),
      projectTag: 'Grabbit',
      customTags: ['metrics'],
      displayName: 'Workspace usage chart',
      windowSignature: { appName: 'Arc', windowTitle: 'PostHog' }
    },
    {
      id: 'cap-6',
      kind: 'screenshot',
      path: `${MOCK_ROOT}/Marketing/Autumn launch hero.png`,
      createdAt: new Date(now - day - 5 * hour).toISOString(),
      projectTag: 'Marketing',
      customTags: ['hero', 'wip'],
      displayName: 'Autumn launch hero',
      windowSignature: { appName: 'Figma', windowTitle: 'Campaign Deck' }
    },
    {
      id: 'cap-7',
      kind: 'screenshot',
      path: `${MOCK_ROOT}/Grabbit Mobile/Capture sheet flow.png`,
      createdAt: new Date(now - 2 * day).toISOString(),
      projectTag: 'Grabbit Mobile',
      customTags: ['ios'],
      displayName: 'Capture sheet flow',
      windowSignature: { appName: 'Simulator', windowTitle: 'iPhone 16 Pro' }
    },
    {
      id: 'cap-8',
      kind: 'screenshot',
      path: `${MOCK_ROOT}/Brand/Color accent card.png`,
      createdAt: new Date(now - 3 * day).toISOString(),
      projectTag: 'Brand',
      customTags: ['tokens'],
      displayName: 'Color accent card'
    },
    {
      id: 'cap-9',
      kind: 'screenshot',
      path: `${MOCK_ROOT}/Screenshot 2026-11-27 at 1.01.41 PM.png`,
      createdAt: new Date(now - 21 * day).toISOString(),
      customTags: [],
      displayName: 'Screenshot 2026-11-27 at 1.01.41 PM',
      windowSignature: { appName: 'Dock' }
    }
  ]

  const fileUrls = new Map<string, string>([
    [captures[0].path, imgBilling],
    [captures[1].path, imgCode],
    [captures[2].path, imgWire],
    [captures[3].path, imgAnalytics],
    [captures[4].path, imgRevenue],
    [captures[5].path, imgPoster],
    [captures[6].path, imgMobile],
    [captures[7].path, imgToast],
    [captures[8].path, imgDockCrop]
  ])

  const drafts = new Map<string, ToTidyDraft>([
    [
      'cap-1',
      {
        captureId: 'cap-1',
        phase: 'ready',
        updatedAt: new Date(now - 10 * 60 * 1000).toISOString(),
        suggestion: {
          captureId: 'cap-1',
          suggestedName: 'Pricing tiers comparison',
          suggestedProject: 'Marketing',
          projectRecommendations: [
            { project: 'Marketing', reason: 'Matches launch and pricing assets.' },
            { project: 'Grabbit', reason: 'Product page reference for Grabbit.' }
          ],
          confidence: 0.92,
          rationale: 'Three-column SaaS pricing layout from Safari.',
          provider: 'gemini'
        }
      }
    ],
    [
      'cap-2',
      {
        captureId: 'cap-2',
        phase: 'ready',
        updatedAt: new Date(now - 40 * 60 * 1000).toISOString(),
        suggestion: {
          captureId: 'cap-2',
          suggestedName: 'Selection helper snippet',
          suggestedProject: 'Grabbit',
          projectRecommendations: [
            { project: 'Grabbit', reason: 'TypeScript hook from the Grabbit codebase.' }
          ],
          confidence: 0.89,
          rationale: 'Editor screenshot of useLibrarySelection.ts.',
          provider: 'gemini'
        }
      }
    ],
    [
      'cap-3',
      {
        captureId: 'cap-3',
        phase: 'pending',
        updatedAt: new Date(now - 2 * hour).toISOString(),
        suggestion: null
      }
    ],
    [
      'cap-9',
      {
        captureId: 'cap-9',
        phase: 'ready',
        updatedAt: new Date(now - 2 * hour).toISOString(),
        suggestion: {
          captureId: 'cap-9',
          suggestedName: null,
          suggestedProject: null,
          confidence: 0.91,
          recommendDiscard: {
            reason: 'This looks like an accidental partial crop of the Dock.'
          },
          provider: 'gemini'
        }
      }
    ]
  ])

  const chats: LibraryChatThread[] = [
    {
      id: 'chat-1',
      title: 'Clean up overlapping project folders',
      createdAt: now - 2 * hour,
      updatedAt: now - 90 * 60 * 1000,
      messages: [
        {
          id: 'm-1',
          role: 'user',
          content: 'Are there any project folders I should merge?',
          createdAt: now - 2 * hour
        },
        {
          id: 'm-2',
          role: 'assistant',
          content:
            'You have a single item in Grabbit Mobile alongside your main Grabbit product captures. Merging them keeps both desktop and iOS references in one place.',
          createdAt: now - 90 * 60 * 1000,
          suggestions: [
            {
              id: 'sug-merge-1',
              from: 'Grabbit Mobile',
              into: 'Grabbit',
              name: 'Grabbit',
              reason: 'Consolidate desktop and mobile product captures under one folder.',
              previewFromIds: ['cap-7'],
              previewIntoIds: ['cap-4', 'cap-5'],
              status: 'pending'
            }
          ]
        }
      ]
    }
  ]

  return {
    settings: {
      destinationFolder: MOCK_ROOT,
      onboardingComplete: true,
      libraryIntroSeen: true,
      organizeProvider: 'gemini',
      openAICompatBaseUrl: OPENAI_COMPAT_DEFAULTS.baseUrl,
      openAICompatModel: OPENAI_COMPAT_DEFAULTS.model,
      libraryWidth: 1100,
      libraryHeight: 740,
      recordingBackground: 'warm',
      micEnabledDefault: false,
      libraryGroupBy: 'project',
      libraryMediaFilter: [],
      librarySidebarWidth: 268,
      shortcuts: { ...DEFAULT_SHORTCUTS },
      organizingStyle:
        'Groups captures by product or campaign folder (Grabbit, Marketing, Brand) with short, sentence-case descriptive names.',
      organizingStyleUpdatedAt: new Date(now - day).toISOString(),
      organizingStyleProvider: 'gemini'
    },
    geminiConnected: true,
    geminiKeyHint: 'x7Qa',
    openAICompatConnected: false,
    openAICompatKeyHint: null,
    appleFMAvailable: true,
    captures,
    projects: ['Brand', 'Grabbit', 'Grabbit Mobile', 'Marketing'],
    fileUrls,
    drafts,
    dismissedDraftIds: new Set(),
    chats,
    activeChatId: 'chat-1',
    routePayloads: {},
    isWorking: false
  }
}

let state: MockState = createInitialState()

/** Sample folders. Each keeps its own library while another one is in use. */
const mockFolders = ['Grabbit', 'Client work', 'References'].map((name) => ({
  name,
  path: `/Users/demo/Pictures/${name}`,
  library: null as Pick<
    MockState,
    'captures' | 'projects' | 'drafts' | 'dismissedDraftIds' | 'chats' | 'activeChatId'
  > | null
}))
let connectedMockFolders = mockFolders.slice(0, 2)

function mockWorkspaces(): Workspace[] {
  return connectedMockFolders.map(({ name, path }) => ({
    path,
    name,
    displayPath: path.replace('/Users/demo', '~'),
    active: path === state.settings.destinationFolder,
    available: true
  }))
}

function switchMockWorkspace(path: string): void {
  const from = mockFolders.find((f) => f.path === state.settings.destinationFolder)
  const to = connectedMockFolders.find((f) => f.path === path)
  if (!from || !to || from === to) return
  const { captures, projects, drafts, dismissedDraftIds, chats, activeChatId } = state
  from.library = { captures, projects, drafts, dismissedDraftIds, chats, activeChatId }
  state = {
    ...state,
    ...(to.library ?? {
      captures: [],
      projects: [],
      drafts: new Map(),
      dismissedDraftIds: new Set<string>(),
      chats: [],
      activeChatId: null
    }),
    settings: { ...state.settings, destinationFolder: path }
  }
  emitHistory()
  emitToTidy()
}
/** Reads the words out of the sample pictures, as the Mac app does with real ones. */
function mockContents(capture: CaptureRecord): ImageContents | undefined {
  const url = state.fileUrls.get(capture.path)
  if (!url?.startsWith('data:image/svg')) return undefined
  const svg = decodeURIComponent(url.slice(url.indexOf(',') + 1))
  const lines = Array.from(svg.matchAll(/<text[^>]*>([^<]*)</g), (m) => m[1])
  return { text: lines.join('\n'), labels: [] }
}

const historyListeners = new Set<() => void>()
const toTidyListeners = new Set<(snapshot: ToTidySnapshot) => void>()
const libraryChatListeners = new Set<(threads: LibraryChatThreadSummary[]) => void>()
const routeListeners = new Set<(route: string) => void>()
const recordStopListeners = new Set<() => void>()
const noticeListeners = new Set<(message: string) => void>()

function emitNotice(message: string): void {
  noticeListeners.forEach((cb) => cb(message))
}

function emitHistory(): void {
  historyListeners.forEach((cb) => cb())
}

function buildToTidySnapshot(): ToTidySnapshot {
  const candidates = state.captures.filter(
    (c) =>
      (needsTidying(c) || state.drafts.get(c.id)?.userRequested) &&
      !state.dismissedDraftIds.has(c.id)
  )
  const drafts: ToTidyDraft[] = []
  for (const c of candidates) {
    const existing = state.drafts.get(c.id)
    if (existing) {
      drafts.push(existing)
    } else {
      drafts.push({
        captureId: c.id,
        phase: 'pending',
        suggestion: null,
        updatedAt: c.createdAt
      })
    }
  }
  const readyCount = drafts.filter((d) => d.phase === 'ready' && d.suggestion).length
  const isWorking = state.isWorking || drafts.some((d) => d.phase === 'loading')
  return {
    drafts,
    candidateCount: candidates.length,
    readyCount,
    isWorking
  }
}

function emitToTidy(): void {
  const snap = buildToTidySnapshot()
  toTidyListeners.forEach((cb) => cb(snap))
}

function navigateTo(route: RendererRoute, payload?: unknown): void {
  if (payload !== undefined) {
    state.routePayloads[route] = payload
  }
  const nextHash = `#/${route}`
  if (window.location.hash !== nextHash) {
    window.location.hash = nextHash
  }
  routeListeners.forEach((cb) => cb(route))
}

function ensureProject(name: string | undefined): void {
  if (!name?.trim()) return
  const trimmed = name.trim()
  if (!state.projects.some((p) => sameCI(p, trimmed))) {
    state.projects = [...state.projects, trimmed].sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
    )
  }
}

function defaultSuggestionFor(capture: CaptureRecord): OrganizeSuggestion {
  const existing = state.drafts.get(capture.id)?.suggestion
  if (existing) return existing
  const baseTitle =
    capture.windowSignature?.windowTitle?.split('—')[0]?.trim() ||
    capture.displayName ||
    'Captured screen'
  const suggestedProject =
    capture.projectTag || (capture.windowSignature?.appName === 'Figma' ? 'Brand' : 'Grabbit')
  return {
    captureId: capture.id,
    suggestedName: baseTitle.replace(/\.[^.]+$/, ''),
    suggestedProject,
    projectRecommendations: [
      { project: suggestedProject, reason: 'Best match based on recent mock captures.' },
      { project: 'Marketing', reason: 'Alternative folder for shareable visuals.' }
    ],
    confidence: 0.86,
    rationale: 'Generated in browser preview mode.',
    provider: state.settings.organizeProvider
  }
}

function sortedChatSummaries(): LibraryChatThreadSummary[] {
  return [...state.chats].sort((a, b) => b.updatedAt - a.updatedAt).map(summarizeThread)
}

function createMockApi(): Window['grabbit'] {
  return {
    settingsGet: async () => ({ ...state.settings }),
    settingsSet: async (partial) => {
      const patch = (partial ?? {}) as Partial<AppSettings>
      state.settings = {
        ...state.settings,
        ...patch,
        shortcuts: patch.shortcuts ? mergeShortcuts(patch.shortcuts) : state.settings.shortcuts
      }
      return { ...state.settings }
    },
    settingsPickFolder: async () => {
      emitNotice('Folder picker is mocked in browser preview')
      return { ...state.settings }
    },
    workspacesList: async () => mockWorkspaces(),
    workspacesConnect: async () => {
      const next = mockFolders.find((f) => !connectedMockFolders.includes(f))
      if (next) connectedMockFolders = [...connectedMockFolders, next]
      else emitNotice('Folder picker is mocked in browser preview')
      return mockWorkspaces()
    },
    workspacesSwitch: async (path) => {
      switchMockWorkspace(path)
      return mockWorkspaces()
    },
    workspacesRemove: async (path) => {
      connectedMockFolders = connectedMockFolders.filter(
        (f) => f.path !== path || path === state.settings.destinationFolder
      )
      return mockWorkspaces()
    },
    historyList: async () => [...state.captures],
    onHistoryChanged: (cb) => {
      historyListeners.add(cb)
      return () => {
        historyListeners.delete(cb)
      }
    },
    libraryBrowse: async (relativePath, view): Promise<LibraryBrowseResult> => {
      const normalized = (relativePath || '').replace(/^\/+|\/+$/g, '')
      const primary = (view || 'all') as LibraryPrimaryView
      const matchesView = (c: CaptureRecord) => {
        if (primary === 'audio') return c.kind === 'audio'
        if (primary === 'media') return c.kind === 'screenshot' || c.kind === 'recording'
        return true
      }
      const folders: LibraryFolderEntry[] = normalized
        ? []
        : state.projects.map((name) => ({
            name,
            relativePath: name,
            itemCount: state.captures.filter(
              (c) => c.projectTag && sameCI(c.projectTag, name) && matchesView(c)
            ).length
          }))
      const files = state.captures.filter((c) => {
        if (!matchesView(c)) return false
        if (!normalized) return !c.projectTag
        return Boolean(c.projectTag && sameCI(c.projectTag, normalized))
      })
      return { root: MOCK_ROOT, relativePath: normalized, folders, files }
    },
    librarySearch: async (query) => ({
      matches: searchCaptures(
        query,
        state.captures.map((c) => ({
          id: c.id,
          name: c.displayName ?? '',
          project: c.projectTag,
          contents: mockContents(c)
        }))
      ),
      unread: 0
    }),
    libraryListProjects: async () => [...state.projects],
    libraryCreateProject: async (name) => {
      const trimmed = name.trim()
      if (!trimmed || sameCI(trimmed, 'None')) return { ok: false, reason: 'invalid' }
      if (state.projects.some((p) => sameCI(p, trimmed))) return { ok: false, reason: 'exists' }
      ensureProject(trimmed)
      return { ok: true, name: trimmed }
    },
    libraryRenameProject: async (from, to) => {
      const nextName = to.trim()
      if (!nextName || !state.projects.some((p) => sameCI(p, from))) return { ok: false }
      state.projects = state.projects
        .filter((p) => !sameCI(p, from))
        .concat(nextName)
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
      state.captures = state.captures.map((c) => {
        if (!c.projectTag || !sameCI(c.projectTag, from)) return c
        const nextPath = buildPath(nextName, c.displayName || 'Untitled', extOf(c.path))
        const url = state.fileUrls.get(c.path)
        if (url) state.fileUrls.set(nextPath, url)
        return { ...c, projectTag: nextName, path: nextPath }
      })
      emitHistory()
      emitToTidy()
      return { ok: true, from, to: nextName, remaps: [] }
    },
    libraryMergeProjects: async (from, to) => {
      const target = to.trim()
      if (!target) return { ok: false }
      ensureProject(target)
      state.projects = state.projects.filter((p) => !sameCI(p, from))
      state.captures = state.captures.map((c) => {
        if (!c.projectTag || !sameCI(c.projectTag, from)) return c
        const nextPath = buildPath(target, c.displayName || 'Untitled', extOf(c.path))
        const url = state.fileUrls.get(c.path)
        if (url) state.fileUrls.set(nextPath, url)
        return { ...c, projectTag: target, path: nextPath }
      })
      emitHistory()
      emitToTidy()
      return { ok: true, from, to: target, remaps: [] }
    },
    libraryDeleteProject: async (name) => {
      const removedIds = state.captures
        .filter((c) => c.projectTag && sameCI(c.projectTag, name))
        .map((c) => c.id)
      state.captures = state.captures.filter((c) => !removedIds.includes(c.id))
      state.projects = state.projects.filter((p) => !sameCI(p, name))
      for (const id of removedIds) state.drafts.delete(id)
      emitHistory()
      emitToTidy()
      return { ok: true, removedIds }
    },
    historyRename: async (id, newBaseName) => {
      const trimmed = newBaseName.trim()
      const idx = state.captures.findIndex((c) => c.id === id)
      if (idx < 0 || !trimmed) return null
      const prev = state.captures[idx]
      const nextPath = buildPath(prev.projectTag, trimmed, extOf(prev.path))
      const url = state.fileUrls.get(prev.path)
      if (url) state.fileUrls.set(nextPath, url)
      const updated: CaptureRecord = { ...prev, displayName: trimmed, path: nextPath }
      state.captures[idx] = updated
      if (!needsTidying(updated)) state.drafts.delete(id)
      emitHistory()
      emitToTidy()
      return updated
    },
    historyGet: async (id) => state.captures.find((c) => c.id === id),
    historyUpdate: async (id, patchRaw) => {
      const patch = (patchRaw ?? {}) as Partial<CaptureRecord>
      const idx = state.captures.findIndex((c) => c.id === id)
      if (idx < 0) return null
      const prev = state.captures[idx]
      const nextProject =
        patch.projectTag !== undefined ? patch.projectTag || undefined : prev.projectTag
      if (nextProject) ensureProject(nextProject)
      const nextName = patch.displayName ?? prev.displayName ?? 'Untitled'
      const nextPath = buildPath(nextProject, nextName, extOf(prev.path))
      const url = state.fileUrls.get(prev.path)
      if (url) state.fileUrls.set(nextPath, url)
      const updated: CaptureRecord = {
        ...prev,
        ...patch,
        projectTag: nextProject,
        path: nextPath
      }
      state.captures[idx] = updated
      if (!needsTidying(updated)) state.drafts.delete(id)
      if (patch.projectTag !== undefined && !nextProject) state.dismissedDraftIds.delete(id)
      emitHistory()
      emitToTidy()
      return updated
    },
    historyDelete: async (id): Promise<DeleteCaptureResult> => {
      const idx = state.captures.findIndex((c) => c.id === id)
      if (idx < 0) return { ok: false }
      const [record] = state.captures.splice(idx, 1)
      state.drafts.delete(id)
      emitHistory()
      emitToTidy()
      return { ok: true, record, trashPath: `/Users/demo/.Trash/${record.id}${extOf(record.path)}` }
    },
    historyRestore: async (reqRaw) => {
      const req = reqRaw as RestoreCaptureRequest
      if (!req?.record) return null
      if (!state.captures.some((c) => c.id === req.record.id)) {
        state.captures = [req.record, ...state.captures]
      }
      if (req.record.projectTag) ensureProject(req.record.projectTag)
      emitHistory()
      emitToTidy()
      return req.record
    },
    historyReveal: async () => emitNotice('Reveal in Finder is mocked in browser preview'),
    historyRevealPath: async () => emitNotice('Reveal in Finder is mocked in browser preview'),
    historyRevealTrashed: async () => {
      emitNotice('Reveal in Trash is mocked in browser preview')
      return true
    },
    historyCopy: async () => {
      emitNotice('Copied capture (mocked)')
      return true
    },
    historyImportImages: async (rawItems) => {
      const items = Array.isArray(rawItems) ? (rawItems as ImportImageInput[]) : []
      const imported: CaptureRecord[] = []
      for (const item of items) {
        const id = `mock-import-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
        const rawName =
          'path' in item ? item.path.split(/[\\/]/).pop() || 'Imported.png' : item.name || 'Imported.png'
        const displayName = rawName.replace(/\.[^.]+$/, '') || 'Imported'
        const filePath = `/Users/demo/Desktop/${rawName}`
        if ('bytes' in item && item.bytes instanceof Uint8Array && item.bytes.byteLength > 0) {
          const blob = new Blob([new Uint8Array(item.bytes)], { type: item.mimeType || 'image/png' })
          state.fileUrls.set(filePath, URL.createObjectURL(blob))
        }
        const record: CaptureRecord = {
          id,
          kind: 'screenshot',
          path: filePath,
          createdAt: new Date().toISOString(),
          customTags: [],
          displayName
        }
        imported.push(record)
      }
      if (imported.length > 0) {
        state.captures = [...imported, ...state.captures]
        emitHistory()
        emitToTidy()
      }
      return imported
    },
    getPathForFile: () => '',
    captureFullscreen: async () => {
      emitNotice('Fullscreen capture is mocked in browser preview')
      return null
    },
    captureRegion: async () => {
      navigateTo('region')
      return null
    },
    captureWindow: async () => {
      navigateTo('window-pick')
      return null
    },
    captureBarShow: async () => navigateTo('capture-bar'),
    listWindows: async () => [
      { id: 'win-1', name: 'Cursor — grabbit-desktop' },
      { id: 'win-2', name: 'Figma — Grabbit Design System' },
      { id: 'win-3', name: 'Safari — Pricing Reference' },
      { id: 'win-4', name: 'Terminal — zsh' }
    ],
    recordStart: async () => {
      emitNotice('Screen recording is mocked in browser preview')
      return { ok: false }
    },
    recordStop: async () => null,
    recordStatus: async () => ({ active: false }),
    recordTempPath: async () => '/tmp/grabbit-preview.webm',
    recordWriteAndFinalize: async () => null,
    annotateOpen: async (id) => {
      const item = state.captures.find((c) => c.id === id)
      if (!item) return false
      const payload: AnnotatePayload = { captureId: item.id, path: item.path, kind: item.kind }
      navigateTo(item.kind === 'recording' ? 'video-annotate' : 'annotate', payload)
      return true
    },
    annotateSave: async (id, dataUrl) => {
      const item = state.captures.find((c) => c.id === id)
      if (!item) return false
      state.fileUrls.set(item.path, dataUrl)
      emitHistory()
      emitNotice('Saved annotation in preview memory')
      return true
    },
    libraryShow: async () => navigateTo('library'),
    settingsShow: async () => navigateTo('settings'),
    kitchenSinkShow: async () => navigateTo('kitchen-sink'),
    kitchenSinkToast: async (message, withAction) => {
      const payload: ToastPayload = {
        captureId: '',
        path: '',
        kind: 'screenshot',
        message,
        actionTitle: withAction ? 'Open' : undefined
      }
      state.routePayloads.toast = payload
      emitNotice(`Toast: ${message}`)
    },
    onboardingComplete: async () => {
      state.settings = { ...state.settings, onboardingComplete: true }
      navigateTo('library')
      return { ...state.settings }
    },
    permissionsScreen: async () => true,
    permissionsAccessibility: async () => true,
    permissionsOpenScreen: async () => emitNotice('System Settings is mocked in browser preview'),
    permissionsOpenAccessibility: async () =>
      emitNotice('System Settings is mocked in browser preview'),
    aiStatus: async () => ({
      geminiConnected: state.geminiConnected,
      geminiKeyHint: state.geminiKeyHint,
      openAICompatConnected: state.openAICompatConnected,
      openAICompatKeyHint: state.openAICompatKeyHint,
      appleFMAvailable: state.appleFMAvailable,
      provider: state.settings.organizeProvider,
      helper: { available: true, screenTrusted: true, accessibilityTrusted: true }
    }),
    aiConnectGemini: async (key) => {
      state.geminiConnected = Boolean(key?.trim())
      state.geminiKeyHint = keyHint(key)
      return { geminiConnected: state.geminiConnected }
    },
    aiDisconnectGemini: async () => {
      state.geminiConnected = false
      state.geminiKeyHint = null
      return { geminiConnected: false }
    },
    aiConnectOpenAICompat: async (key) => {
      state.openAICompatConnected = Boolean(key?.trim())
      state.openAICompatKeyHint = keyHint(key)
      return { openAICompatConnected: state.openAICompatConnected }
    },
    aiDisconnectOpenAICompat: async () => {
      state.openAICompatConnected = false
      state.openAICompatKeyHint = null
      return { openAICompatConnected: false }
    },
    aiSetProvider: async (provider) => {
      state.settings = { ...state.settings, organizeProvider: provider as OrganizeProvider }
      return { ...state.settings }
    },
    organizeSuggest: async (id) => {
      const item = state.captures.find((c) => c.id === id)
      return item ? defaultSuggestionFor(item) : null
    },
    organizeApply: async (suggestionRaw): Promise<OrganizeApplyResult | null> => {
      const suggestion = suggestionRaw as OrganizeSuggestion
      const idx = state.captures.findIndex((c) => c.id === suggestion.captureId)
      if (idx < 0) return null
      const prev = state.captures[idx]
      const nextProject = suggestion.suggestedProject?.trim() || prev.projectTag
      const nextName = suggestion.suggestedName?.trim() || prev.displayName || 'Untitled'
      if (nextProject) ensureProject(nextProject)
      const nextPath = buildPath(nextProject, nextName, extOf(prev.path))
      const url = state.fileUrls.get(prev.path)
      if (url) state.fileUrls.set(nextPath, url)
      state.captures[idx] = {
        ...prev,
        displayName: nextName,
        projectTag: nextProject,
        path: nextPath
      }
      state.drafts.delete(prev.id)
      emitHistory()
      emitToTidy()
      return {
        captureId: prev.id,
        path: nextPath,
        name: nextName,
        projectTag: nextProject
      }
    },
    organizeDismiss: async () => true,
    organizeRevert: async (snapshotRaw): Promise<OrganizeApplyResult | null> => {
      const snapshot = snapshotRaw as CaptureLocationSnapshot & { captureId: string }
      const idx = state.captures.findIndex((c) => c.id === snapshot.captureId)
      if (idx < 0) return null
      const prev = state.captures[idx]
      const nextProject = snapshot.projectTag || undefined
      const nextName = snapshot.name || prev.displayName || 'Untitled'
      if (nextProject) ensureProject(nextProject)
      const nextPath = buildPath(nextProject, nextName, extOf(prev.path))
      const url = state.fileUrls.get(prev.path)
      if (url) state.fileUrls.set(nextPath, url)
      state.captures[idx] = {
        ...prev,
        displayName: nextName,
        projectTag: nextProject,
        path: nextPath
      }
      emitHistory()
      emitToTidy()
      return {
        captureId: prev.id,
        path: nextPath,
        name: nextName,
        projectTag: nextProject
      }
    },
    organizeDescribeStyle: async () => {
      state.settings = {
        ...state.settings,
        organizingStyle:
          'Groups captures by product or campaign folder (Grabbit, Marketing, Brand) with short, sentence-case descriptive names.',
        organizingStyleUpdatedAt: new Date().toISOString(),
        organizingStyleProvider: 'gemini'
      }
      return { ok: true, settings: { ...state.settings } }
    },
    libraryChatAsk: async (message): Promise<LibraryChatAskResult> => {
      await new Promise((resolve) => setTimeout(resolve, 900))
      const lower = (message || '').toLowerCase()
      if (/\b(re)?name/.test(lower)) {
        return {
          ok: true,
          reply: 'Here are some clearer names.',
          suggestions: [],
          renames: state.captures.slice(0, 3).map((c, i) => ({
            id: `ren-${Date.now()}-${i}`,
            captureId: c.id,
            currentName: c.displayName ?? c.id,
            name: `${c.projectTag ?? 'Capture'} Example Name ${i + 1}`,
            reason: 'Says what the screen shows.'
          })),
          provider: 'gemini'
        }
      }
      if (/\b(trash|delete)/.test(lower)) {
        return {
          ok: true,
          reply: 'One file looks like an accident.',
          suggestions: [],
          trashes: state.captures
            .filter((c) => c.windowSignature?.appName === 'Dock')
            .map((c) => ({
              id: `trash-${Date.now()}`,
              captureId: c.id,
              fileName: c.displayName ?? c.id,
              reason: 'This is an accidental crop of the Dock.'
            })),
          provider: 'gemini'
        }
      }
      if (/\b(move|belong)/.test(lower)) {
        return {
          ok: true,
          reply: 'This one fits better with your brand files.',
          suggestions: [],
          moves: state.captures
            .filter((c) => c.projectTag === 'Marketing')
            .slice(0, 1)
            .map((c) => ({
              id: `move-${Date.now()}`,
              captureId: c.id,
              fileName: c.displayName ?? c.id,
              from: c.projectTag ?? '',
              to: 'Brand',
              reason: 'It shows brand artwork rather than campaign material.'
            })),
          provider: 'gemini'
        }
      }
      const wantsMerge = lower.includes('merge') || lower.includes('folder')
      return {
        ok: true,
        reply: wantsMerge
          ? 'In this preview library, Grabbit Mobile only holds one capture and could be merged into Grabbit for a cleaner sidebar.'
          : `Preview reply: you currently have ${state.captures.length} mock captures across ${state.projects.length} projects. Ask about merging folders to see a suggestion card.`,
        suggestions: wantsMerge
          ? [
              {
                id: `sug-${Date.now()}`,
                from: 'Grabbit Mobile',
                into: 'Grabbit',
                name: 'Grabbit',
                reason: 'Keep mobile and desktop product shots together.',
                previewFromIds: ['cap-7'],
                previewIntoIds: ['cap-4', 'cap-5']
              }
            ]
          : [],
        provider: 'gemini'
      }
    },
    libraryChatBootstrap: async (): Promise<LibraryChatBootstrap> => {
      const active = state.chats.find((c) => c.id === state.activeChatId) ?? null
      return { activeId: active?.id ?? null, active, threads: sortedChatSummaries() }
    },
    libraryChatList: async () => sortedChatSummaries(),
    libraryChatGet: async (id) => state.chats.find((c) => c.id === id) ?? null,
    libraryChatSave: async (threadRaw) => {
      const input = threadRaw as LibraryChatThread
      const now = Date.now()
      const firstUser = input.messages.find((m) => m.role === 'user')
      const title = firstUser
        ? firstUser.content.trim().replace(/\s+/g, ' ').replace(/[.…]+$/, '').slice(0, 52)
        : (input.title || 'New chat').replace(/[.…]+$/, '')
      const saved: LibraryChatThread = {
        ...input,
        title: title || 'New chat',
        updatedAt: lastChatActivity(input.messages, now)
      }
      state.chats = [...state.chats.filter((c) => c.id !== saved.id), saved]
      state.activeChatId = saved.id
      return { ok: true, thread: saved, threads: sortedChatSummaries() }
    },
    libraryChatOpen: async (id) => {
      const thread = state.chats.find((c) => c.id === id)
      if (!thread) return { ok: false }
      state.activeChatId = thread.id
      return { ok: true, thread, threads: sortedChatSummaries() }
    },
    libraryChatCreate: async () => {
      const now = Date.now()
      state.activeChatId = null
      const thread: LibraryChatThread = {
        id: `chat-${now}`,
        title: 'New chat',
        createdAt: now,
        updatedAt: now,
        messages: []
      }
      return { ok: true, thread, threads: sortedChatSummaries() }
    },
    libraryChatDelete: async (id) => {
      const existed = state.chats.some((c) => c.id === id)
      if (!existed) return { ok: false }
      state.chats = state.chats.filter((c) => c.id !== id)
      if (state.activeChatId === id) state.activeChatId = null
      return { ok: true, threads: sortedChatSummaries(), activeId: state.activeChatId }
    },
    onLibraryChatChanged: (cb) => {
      libraryChatListeners.add(cb as (threads: LibraryChatThreadSummary[]) => void)
      return () => {
        libraryChatListeners.delete(cb as (threads: LibraryChatThreadSummary[]) => void)
      }
    },
    toTidyGet: async () => buildToTidySnapshot(),
    toTidyDismiss: async (id) => {
      state.dismissedDraftIds.add(id)
      state.drafts.delete(id)
      const snap = buildToTidySnapshot()
      emitToTidy()
      return snap
    },
    toTidyNudge: async () => buildToTidySnapshot(),
    toTidyRunNow: async (ids) => {
      const targetIds = Array.isArray(ids) && ids.length ? ids : state.captures.filter(needsTidying).map((c) => c.id)
      for (const id of targetIds) {
        state.dismissedDraftIds.delete(id)
        state.drafts.set(id, {
          captureId: id,
          phase: 'loading',
          suggestion: null,
          updatedAt: new Date().toISOString(),
          userRequested: true
        })
      }
      emitToTidy()
      window.setTimeout(() => {
        for (const id of targetIds) {
          const item = state.captures.find((c) => c.id === id)
          if (!item) continue
          if (state.drafts.get(id)?.phase !== 'loading') continue
          state.drafts.set(id, {
            captureId: id,
            phase: 'ready',
            suggestion: defaultSuggestionFor(item),
            updatedAt: new Date().toISOString(),
            userRequested: true
          })
        }
        emitToTidy()
      }, 650)
      return buildToTidySnapshot()
    },
    toTidyCancel: async (ids) => {
      for (const id of ids) {
        const current = state.drafts.get(id)
        if (current?.phase === 'loading') {
          state.drafts.set(id, { ...current, phase: 'pending', updatedAt: new Date().toISOString() })
        }
      }
      const snap = buildToTidySnapshot()
      emitToTidy()
      return snap
    },
    onToTidyChanged: (cb) => {
      toTidyListeners.add(cb as (snapshot: ToTidySnapshot) => void)
      return () => {
        toTidyListeners.delete(cb as (snapshot: ToTidySnapshot) => void)
      }
    },
    toastOpenAnnotate: async (id) => {
      const target = state.captures.find((c) => c.id === id) ?? state.captures[0]
      if (!target) return
      navigateTo('annotate', {
        captureId: target.id,
        path: target.path,
        kind: target.kind
      } satisfies AnnotatePayload)
    },
    toastDismiss: async () => {
      // Keep the standalone #/toast route visible after its 6s auto-dismiss timer.
      if (currentHashRoute() === 'toast') return
      emitNotice('Toast dismissed')
    },
    regionSelected: (region) => emitNotice(`Region selected: ${JSON.stringify(region)}`),
    regionCancel: () => emitNotice('Region selection cancelled'),
    windowSelected: async (sourceId) => {
      emitNotice(`Window selected: ${sourceId}`)
      return null
    },
    windowCancel: () => emitNotice('Window picker cancelled'),
    helperStatus: async () => ({
      available: true,
      screenTrusted: true,
      accessibilityTrusted: true,
      appleFMAvailable: state.appleFMAvailable
    }),
    getRoutePayload: async () => {
      const route = currentHashRoute()
      if (state.routePayloads[route] !== undefined) return state.routePayloads[route]
      const sample = state.captures[3] ?? state.captures[0]
      if (!sample) return null
      if (route === 'annotate' || route === 'video-annotate') {
        return {
          captureId: sample.id,
          path: sample.path,
          kind: route === 'video-annotate' ? 'recording' : 'screenshot'
        } satisfies AnnotatePayload
      }
      if (route === 'toast') {
        return {
          captureId: sample.id,
          path: sample.path,
          kind: 'screenshot',
          thumbnailDataUrl: state.fileUrls.get(sample.path)
        } satisfies ToastPayload
      }
      return null
    },
    readFileDataUrl: async (filePath): Promise<ReadFileDataUrlResult> => {
      if (!filePath) return null
      return state.fileUrls.get(filePath) ?? null
    },
    cloudStatus: async () => ({
      state: 'local',
      isUbiquitous: false,
      fileSize: 245760,
      fileAllocatedSize: 245760
    }),
    ensureLocal: async () => ({ ok: true, state: 'local', downloaded: false }),
    quit: async () => emitNotice('Quit is disabled in browser preview'),
    onRecordRequestStop: (cb) => {
      recordStopListeners.add(cb)
      return () => {
        recordStopListeners.delete(cb)
      }
    },
    onRouteNavigate: (cb) => {
      routeListeners.add(cb)
      return () => {
        routeListeners.delete(cb)
      }
    }
  }
}

export function onMockNotice(cb: (message: string) => void): () => void {
  noticeListeners.add(cb)
  return () => {
    noticeListeners.delete(cb)
  }
}

export function resetMockGrabbit(): void {
  state = createInitialState()
  emitHistory()
  emitToTidy()
  emitNotice('Reset preview data')
}

export function installMockGrabbit(): void {
  if (!window.grabbit) {
    window.grabbit = createMockApi()
  }
}
