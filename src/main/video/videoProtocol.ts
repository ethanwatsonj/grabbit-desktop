import { protocol } from 'electron'
import fs from 'fs'
import { VIDEO_SCHEME, videoMimeType } from '../../shared/mediaFiles'
import { getCapture } from '../storage/history'
import { isVideoFilePath } from '../storage/videoCover'

/** Must run before the app is ready. */
export function allowVideoUrls(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: VIDEO_SCHEME, privileges: { standard: true, secure: true, stream: true } }
  ])
}

/** First and last byte asked for, or null when the file has no such part. */
function byteRange(header: string | null, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? '')
  if (!match || (!match[1] && !match[2])) return { start: 0, end: size - 1 }
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  return start <= end ? { start, end } : null
}

function streamFile(filePath: string, start: number, end: number): ReadableStream<Uint8Array> {
  const file = fs.createReadStream(filePath, { start, end })
  const chunks = file[Symbol.asyncIterator]()
  return new ReadableStream({
    async pull(controller) {
      const { value, done } = await chunks.next()
      if (done) controller.close()
      else controller.enqueue(value as Uint8Array)
    },
    cancel() {
      file.destroy()
    }
  })
}

/**
 * Play videos of any size straight from disk, one part at a time. Only captures in the
 * library, by id, so a window can't read other files with this.
 */
export function serveVideos(): void {
  protocol.handle(VIDEO_SCHEME, (request) => {
    const id = decodeURIComponent(new URL(request.url).pathname.slice(1))
    const filePath = getCapture(id)?.path
    if (!filePath || !isVideoFilePath(filePath) || !fs.existsSync(filePath)) {
      return new Response(null, { status: 404 })
    }
    const { size } = fs.statSync(filePath)
    const asked = request.headers.get('range')
    const range = byteRange(asked, size)
    if (!range) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
    }
    const { start, end } = range
    return new Response(streamFile(filePath, start, end), {
      status: asked ? 206 : 200,
      headers: {
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
        'Content-Length': String(end - start + 1),
        'Content-Type': videoMimeType(filePath),
        ...(asked ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {})
      }
    })
  })
}
