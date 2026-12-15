/**
 * Design-system icons — @radix-ui/react-icons at native 15×15 (pairs with Geist).
 *
 * Prefer these exports over importing Radix directly so size / a11y defaults stay consistent.
 */
import { useLayoutEffect, useRef, useState, type ElementType, type Ref } from 'react'
import {
  ArrowLeftIcon as RadixArrowLeftIcon,
  ArrowTopRightIcon as RadixArrowTopRightIcon,
  BorderDashedIcon as RadixBorderDashedIcon,
  CheckIcon as RadixCheckIcon,
  ChevronDownIcon as RadixChevronDownIcon,
  ChevronRightIcon as RadixChevronRightIcon,
  ChevronUpIcon as RadixChevronUpIcon,
  CircleBackslashIcon as RadixCircleBackslashIcon,
  CopyIcon as RadixCopyIcon,
  CropIcon as RadixCropIcon,
  Cross2Icon as RadixCross2Icon,
  CursorArrowIcon as RadixCursorArrowIcon,
  DesktopIcon as RadixDesktopIcon,
  DotFilledIcon as RadixDotFilledIcon,
  EnterFullScreenIcon as RadixEnterFullScreenIcon,
  FaceIcon as RadixFaceIcon,
  GearIcon as RadixGearIcon,
  ImageIcon as RadixImageIcon,
  ListBulletIcon as RadixListBulletIcon,
  MixerHorizontalIcon as RadixMixerHorizontalIcon,
  PauseIcon as RadixPauseIcon,
  Pencil1Icon as RadixPencil1Icon,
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
        viewBox={tight?.viewBox}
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
export const Cross2Icon = createIcon(RadixCross2Icon, 'Cross2Icon')
export const ResetIcon = createIcon(RadixResetIcon, 'ResetIcon')
export const PlusIcon = createIcon(RadixPlusIcon, 'PlusIcon')
export const CircleBackslashIcon = createIcon(RadixCircleBackslashIcon, 'CircleBackslashIcon')
export const ListBulletIcon = createIcon(RadixListBulletIcon, 'ListBulletIcon')
export const ViewGridIcon = createIcon(RadixViewGridIcon, 'ViewGridIcon')
export const ImageIcon = createIcon(RadixImageIcon, 'ImageIcon')
export const VideoIcon = createIcon(RadixVideoIcon, 'VideoIcon')
export const MixerHorizontalIcon = createIcon(RadixMixerHorizontalIcon, 'MixerHorizontalIcon')
export const GearIcon = createIcon(RadixGearIcon, 'GearIcon')
export const ArrowLeftIcon = createIcon(RadixArrowLeftIcon, 'ArrowLeftIcon')
export const CopyIcon = createIcon(RadixCopyIcon, 'CopyIcon')
export const SpeakerLoudIcon = createIcon(RadixSpeakerLoudIcon, 'SpeakerLoudIcon')
export const SpeakerOffIcon = createIcon(RadixSpeakerOffIcon, 'SpeakerOffIcon')
export const PlayIcon = createIcon(RadixPlayIcon, 'PlayIcon')
export const PauseIcon = createIcon(RadixPauseIcon, 'PauseIcon')
export const CursorArrowIcon = createIcon(RadixCursorArrowIcon, 'CursorArrowIcon')
export const Pencil1Icon = createIcon(RadixPencil1Icon, 'Pencil1Icon')
export const ArrowTopRightIcon = createIcon(RadixArrowTopRightIcon, 'ArrowTopRightIcon')
export const SquareIcon = createIcon(RadixSquareIcon, 'SquareIcon')
export const ZoomInIcon = createIcon(RadixZoomInIcon, 'ZoomInIcon')
export const CropIcon = createIcon(RadixCropIcon, 'CropIcon')
export const TextIcon = createIcon(RadixTextIcon, 'TextIcon')
export const FaceIcon = createIcon(RadixFaceIcon, 'FaceIcon')
export const TrashIcon = createIcon(RadixTrashIcon, 'TrashIcon')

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

/** Spotlight glyph — flashlight (clearer than the hatch-square SF Symbol). */
export function SpotlightIcon({ size = ICON_SIZE, className }: IconProps) {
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
      {/* Head */}
      <path
        d="M5.25 1.75h4.5l1.25 3.5H4L5.25 1.75Z"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {/* Body */}
      <rect
        x="5.25"
        y="5.25"
        width="4.5"
        height="7.5"
        rx="1"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      {/* Switch */}
      <path
        d="M7.5 7.75v2"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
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
