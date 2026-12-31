/**
 * Design-system icons — @radix-ui/react-icons at native 15×15 (pairs with Geist).
 *
 * Prefer these exports over importing Radix directly so size / a11y defaults stay consistent.
 */
import { useId, useLayoutEffect, useRef, useState, type ElementType, type Ref } from 'react'
import {
  ArrowLeftIcon as RadixArrowLeftIcon,
  ArrowTopRightIcon as RadixArrowTopRightIcon,
  BorderDashedIcon as RadixBorderDashedIcon,
  CheckIcon as RadixCheckIcon,
  ChevronDownIcon as RadixChevronDownIcon,
  ChevronRightIcon as RadixChevronRightIcon,
  ChatBubbleIcon as RadixChatBubbleIcon,
  ChevronUpIcon as RadixChevronUpIcon,
  CircleBackslashIcon as RadixCircleBackslashIcon,
  CopyIcon as RadixCopyIcon,
  CropIcon as RadixCropIcon,
  Cross2Icon as RadixCross2Icon,
  CursorArrowIcon as RadixCursorArrowIcon,
  CursorTextIcon as RadixCursorTextIcon,
  DesktopIcon as RadixDesktopIcon,
  DotFilledIcon as RadixDotFilledIcon,
  DotsHorizontalIcon as RadixDotsHorizontalIcon,
  EnterFullScreenIcon as RadixEnterFullScreenIcon,
  ExclamationTriangleIcon as RadixExclamationTriangleIcon,
  FaceIcon as RadixFaceIcon,
  GearIcon as RadixGearIcon,
  ImageIcon as RadixImageIcon,
  LayersIcon as RadixLayersIcon,
  ListBulletIcon as RadixListBulletIcon,
  MagnifyingGlassIcon as RadixMagnifyingGlassIcon,
  MixerHorizontalIcon as RadixMixerHorizontalIcon,
  PauseIcon as RadixPauseIcon,
  Pencil1Icon as RadixPencil1Icon,
  Pencil2Icon as RadixPencil2Icon,
  PlayIcon as RadixPlayIcon,
  PlusIcon as RadixPlusIcon,
  ResetIcon as RadixResetIcon,
  SpeakerLoudIcon as RadixSpeakerLoudIcon,
  SpeakerOffIcon as RadixSpeakerOffIcon,
  SquareIcon as RadixSquareIcon,
  TextIcon as RadixTextIcon,
  TrashIcon as RadixTrashIcon,
  VideoIcon as RadixVideoIcon,
  ViewGridIcon as RadixViewGridIcon,
  ZoomInIcon as RadixZoomInIcon
} from '@radix-ui/react-icons'

/** Radix Icons are drawn on a 15×15 canvas. */
export const ICON_SIZE = 15

export type IconPadding = 'default' | 'none'

export type IconProps = {
  size?: number
  className?: string
  /**
   * `default` keeps the 15×15 canvas (optical inset around the glyph).
   * `none` crops the box to the drawn path so inline chrome can hug the icon.
   */
  padding?: IconPadding
}

type RadixIconComponent = ElementType<{
  width?: number | string
  height?: number | string
  viewBox?: string
  className?: string
  style?: { overflow?: string }
  'aria-hidden'?: boolean | 'true'
  ref?: Ref<SVGSVGElement>
}>

type TightCrop = {
  viewBox: string
  width: number
  height: number
}

/** Wrap a Radix icon with design-system defaults (15px, decorative). */
export function createIcon(RadixIcon: RadixIconComponent, displayName: string) {
  function Icon({ size = ICON_SIZE, className, padding = 'default' }: IconProps) {
    const svgRef = useRef<SVGSVGElement>(null)
    const [crop, setCrop] = useState<TightCrop | null>(null)

    useLayoutEffect(() => {
      if (padding !== 'none') {
        setCrop(null)
        return
      }
      const svg = svgRef.current
      if (!svg) return
      let bbox: DOMRect
      try {
        bbox = svg.getBBox()
      } catch {
        return
      }
      if (bbox.width <= 0 || bbox.height <= 0) return
      const scale = size / ICON_SIZE
      setCrop({
        viewBox: `${bbox.x} ${bbox.y} ${bbox.width} ${bbox.height}`,
        width: bbox.width * scale,
        height: bbox.height * scale
      })
    }, [padding, size])

    const tight = padding === 'none' ? crop : null

    return (
      <RadixIcon
        ref={padding === 'none' ? svgRef : undefined}
        width={tight?.width ?? size}
        height={tight?.height ?? size}
        // Passing undefined would erase Radix's own viewBox, so the glyph would
        // stop scaling and drift off-center at any size but 15.
        viewBox={tight?.viewBox ?? `0 0 ${ICON_SIZE} ${ICON_SIZE}`}
        className={className}
        style={tight ? { overflow: 'visible' } : undefined}
        aria-hidden
      />
    )
  }
  Icon.displayName = displayName
  return Icon
}

export const ChevronDownIcon = createIcon(RadixChevronDownIcon, 'ChevronDownIcon')
export const ChevronRightIcon = createIcon(RadixChevronRightIcon, 'ChevronRightIcon')
export const ChevronUpIcon = createIcon(RadixChevronUpIcon, 'ChevronUpIcon')
export const CheckIcon = createIcon(RadixCheckIcon, 'CheckIcon')
export const ChatBubbleIcon = createIcon(RadixChatBubbleIcon, 'ChatBubbleIcon')
export const Cross2Icon = createIcon(RadixCross2Icon, 'Cross2Icon')
export const ResetIcon = createIcon(RadixResetIcon, 'ResetIcon')
export const PlusIcon = createIcon(RadixPlusIcon, 'PlusIcon')
export const CircleBackslashIcon = createIcon(RadixCircleBackslashIcon, 'CircleBackslashIcon')
export const ListBulletIcon = createIcon(RadixListBulletIcon, 'ListBulletIcon')
export const ViewGridIcon = createIcon(RadixViewGridIcon, 'ViewGridIcon')
export const ImageIcon = createIcon(RadixImageIcon, 'ImageIcon')
export const VideoIcon = createIcon(RadixVideoIcon, 'VideoIcon')
export const MagnifyingGlassIcon = createIcon(RadixMagnifyingGlassIcon, 'MagnifyingGlassIcon')
export const MixerHorizontalIcon = createIcon(RadixMixerHorizontalIcon, 'MixerHorizontalIcon')
export const GearIcon = createIcon(RadixGearIcon, 'GearIcon')
export const ArrowLeftIcon = createIcon(RadixArrowLeftIcon, 'ArrowLeftIcon')
export const DotsHorizontalIcon = createIcon(RadixDotsHorizontalIcon, 'DotsHorizontalIcon')
export const CopyIcon = createIcon(RadixCopyIcon, 'CopyIcon')
export const SpeakerLoudIcon = createIcon(RadixSpeakerLoudIcon, 'SpeakerLoudIcon')
export const SpeakerOffIcon = createIcon(RadixSpeakerOffIcon, 'SpeakerOffIcon')
export const PlayIcon = createIcon(RadixPlayIcon, 'PlayIcon')
export const PauseIcon = createIcon(RadixPauseIcon, 'PauseIcon')
export const CursorArrowIcon = createIcon(RadixCursorArrowIcon, 'CursorArrowIcon')
export const CursorTextIcon = createIcon(RadixCursorTextIcon, 'CursorTextIcon')
export const LayersIcon = createIcon(RadixLayersIcon, 'LayersIcon')
export const Pencil1Icon = createIcon(RadixPencil1Icon, 'Pencil1Icon')
export const Pencil2Icon = createIcon(RadixPencil2Icon, 'Pencil2Icon')
export const ArrowTopRightIcon = createIcon(RadixArrowTopRightIcon, 'ArrowTopRightIcon')
export const SquareIcon = createIcon(RadixSquareIcon, 'SquareIcon')
export const ZoomInIcon = createIcon(RadixZoomInIcon, 'ZoomInIcon')
export const CropIcon = createIcon(RadixCropIcon, 'CropIcon')
export const TextIcon = createIcon(RadixTextIcon, 'TextIcon')
export const FaceIcon = createIcon(RadixFaceIcon, 'FaceIcon')
export const TrashIcon = createIcon(RadixTrashIcon, 'TrashIcon')
export const ExclamationTriangleIcon = createIcon(
  RadixExclamationTriangleIcon,
  'ExclamationTriangleIcon'
)

/**
 * Radix has no folder — custom path on the same 15×15 canvas / evenodd fill style
 * as FileIcon / BoxIcon (1px optical stroke, 1.5 corner radius).
 */
export function FolderIcon({ size = ICON_SIZE, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M1.5 4.5C1.5 3.67157 2.17157 3 3 3H5.08579C5.35101 3 5.60536 3.10536 5.79289 3.29289L6.70711 4.20711C6.89464 4.39464 7.14892 4.5 7.41421 4.5H12C12.8284 4.5 13.5 5.17157 13.5 6V11C13.5 11.8284 12.8284 12.5 12 12.5H3C2.17157 12.5 1.5 11.8284 1.5 11V4.5ZM3 4C2.72386 4 2.5 4.22386 2.5 4.5V11C2.5 11.2761 2.72386 11.5 3 11.5H12C12.2761 11.5 12.5 11.2761 12.5 11V6C12.5 5.72386 12.2761 5.5 12 5.5H7.41421C6.88378 5.5 6.37507 5.28929 6 4.91421L5.08579 4H3Z"
        fill="currentColor"
      />
    </svg>
  )
}

/** FolderIcon with an arrow pointing in — move to another project. */
export function FolderMoveIcon({ size = ICON_SIZE, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden
    >
      <path
        d="M2 6V4.5a1 1 0 0 1 1-1h2.09a1 1 0 0 1 .7.29l.92.92a1 1 0 0 0 .7.29H12a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-.5"
        stroke="currentColor"
        strokeLinecap="round"
      />
      <path
        d="M1 8.5h7M6 6.5l2 2-2 2"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Capture-mode composite (region / window / display + optional record badge). */
export function ModeIcon({
  mode
}: {
  mode:
    | 'screenshotRegion'
    | 'screenshotWindow'
    | 'screenshotFullScreen'
    | 'recordFullScreen'
    | 'recordWindow'
    | 'recordRegion'
}) {
  const isRec = mode.startsWith('record')
  let Icon = RadixEnterFullScreenIcon
  if (mode === 'screenshotRegion' || mode === 'recordRegion') Icon = RadixBorderDashedIcon
  else if (mode === 'screenshotWindow' || mode === 'recordWindow') Icon = RadixDesktopIcon

  return (
    <span className="mode-glyph" aria-hidden>
      <Icon width={ICON_SIZE} height={ICON_SIZE} className="mode-glyph__icon" />
      {isRec ? (
        <RadixDotFilledIcon width={9} height={9} className="mode-glyph__rec" />
      ) : null}
    </span>
  )
}

/** Spotlight glyph — clear rectangle over diagonal hatch (SF Symbol: squareshape.on.pattern.diagonalline). */
export function SpotlightIcon({ size = ICON_SIZE, className }: IconProps) {
  const uid = useId().replace(/:/g, '')
  const clipId = `spotlight-outer-${uid}`
  const maskId = `spotlight-hole-${uid}`
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="1" y="1" width="13" height="13" rx="1.5" />
        </clipPath>
        <mask id={maskId}>
          <rect x="0" y="0" width="15" height="15" fill="white" />
          <rect x="4" y="4" width="7" height="7" rx="1" fill="black" />
        </mask>
      </defs>
      {/* Diagonal hatch outside the clear rect */}
      <g clipPath={`url(#${clipId})`} mask={`url(#${maskId})`}>
        <path
          d="M-1 3.5L3.5 -1M-1 7L7 -1M-1 10.5L10.5 -1M-1 14L14 -1M2 16L16 2M5.5 16L16 5.5M9 16L16 9M12.5 16L16 12.5"
          stroke="currentColor"
          strokeWidth="1"
          strokeLinecap="square"
        />
      </g>
      {/* Clear spotlight rectangle */}
      <rect
        x="4"
        y="4"
        width="7"
        height="7"
        rx="1"
        stroke="currentColor"
        strokeWidth="1.2"
      />
    </svg>
  )
}

/** Annotate toolbar tools. */
export function ToolIcon({
  tool,
  size = ICON_SIZE
}: {
  tool: 'select' | 'draw' | 'arrow' | 'rect' | 'spotlight' | 'crop' | 'text' | 'emoji' | 'zoom'
  size?: number
}) {
  switch (tool) {
    case 'select':
      return <CursorArrowIcon size={size} />
    case 'draw':
      return <Pencil1Icon size={size} />
    case 'arrow':
      return <ArrowTopRightIcon size={size} />
    case 'rect':
      return <SquareIcon size={size} />
    case 'spotlight':
      return <SpotlightIcon size={size} />
    case 'zoom':
      return <ZoomInIcon size={size} />
    case 'crop':
      return <CropIcon size={size} />
    case 'text':
      return <TextIcon size={size} />
    case 'emoji':
      return <FaceIcon size={size} />
  }
}

/** Send / submit — upward arrow on 15×15. */
export function ArrowUpIcon({ size = ICON_SIZE, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden
    >
      <path
        d="M7.5 2.5v10M3.5 6.5 7.5 2.5l4 4"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/**
 * Radix has no microphone — custom path on the same 15×15 canvas.
 */
export function MicIcon({
  on,
  size = ICON_SIZE,
  className
}: {
  on: boolean
  size?: number
  className?: string
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden
    >
      <path
        d="M7.5 1.5a2 2 0 0 0-2 2v4a2 2 0 1 0 4 0v-4a2 2 0 0 0-2-2Z"
        fill={on ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path
        d="M3.5 7.5a4 4 0 0 0 8 0M7.5 11.5v2"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  )
}

/** On-device Apple FM — chip / neural mark on 15×15. */
export function AppleFMIcon({ size = ICON_SIZE, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden
    >
      <rect x="2" y="2" width="11" height="11" rx="2.5" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="7.5" cy="7.5" r="2" stroke="currentColor" strokeWidth="1.2" />
      <path
        d="M7.5 3.5v1.25M7.5 10.25V11.5M3.5 7.5h1.25M10.25 7.5H11.5"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  )
}

/** Gemini — four-point sparkle on 15×15. */
export function GeminiIcon({ size = ICON_SIZE, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 15 15"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden
    >
      <path
        d="M7.5 1.5c.35 2.4 1.6 3.65 4 4-2.4.35-3.65 1.6-4 4-.35-2.4-1.6-3.65-4-4 2.4-.35 3.65-1.6 4-4Z"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path
        d="M11.5 9.25c.2 1.15.75 1.7 1.9 1.9-1.15.2-1.7.75-1.9 1.9-.2-1.15-.75-1.7-1.9-1.9 1.15-.2 1.7-.75 1.9-1.9Z"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** OpenAI-compatible / custom endpoint — reuse gear. */
export const OpenAICompatIcon = GearIcon

/** Solid monochrome provider marks on a 24×24 canvas, for large sizes. */
function createLogo(path: string) {
  return function ProviderLogo({ size = 28, className }: IconProps) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="currentColor"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden
      >
        <path d={path} />
      </svg>
    )
  }
}

export const AppleLogo = createLogo(
  'M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701'
)

export const GeminiLogo = createLogo(
  'M12 0c.9 7.2 4.8 11.1 12 12-7.2.9-11.1 4.8-12 12-.9-7.2-4.8-11.1-12-12c7.2-.9 11.1-4.8 12-12Z'
)

export const OpenAILogo = createLogo(
  'M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z'
)
