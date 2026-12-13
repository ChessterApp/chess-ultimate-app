/**
 * Shrink a picked photo before it goes to Clerk's setProfileImage.
 *
 * Clerk rejects files over 10 MB, and a full-resolution iPhone photo (HEIC
 * transcoded to JPEG by the picker) often is. We trim plain borders, center-crop
 * to a square, cap the side at AVATAR_MAX_SIDE and re-encode as JPEG under
 * AVATAR_MAX_BYTES, so any photo uploads whatever its original size.
 */

export const AVATAR_MAX_SIDE = 1024
export const AVATAR_MAX_BYTES = 1024 * 1024
/** Clerk's own limit — the fallback path must stay under it. */
export const CLERK_MAX_BYTES = 10 * 1024 * 1024
const CLERK_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']
const QUALITIES = [0.9, 0.8, 0.7, 0.6, 0.5]

export interface CropRect {
  sx: number
  sy: number
  side: number
  out: number
}

/** Largest centered square of a w×h image, scaled down to at most maxSide. */
export function squareCrop(w: number, h: number, maxSide = AVATAR_MAX_SIDE): CropRect {
  const side = Math.min(w, h)
  return {
    sx: Math.floor((w - side) / 2),
    sy: Math.floor((h - side) / 2),
    side,
    out: Math.min(side, maxSide),
  }
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** Most of each side that can be trimmed as border, so a plain-wall portrait only zooms a little. */
export const BORDER_MAX_TRIM = 0.12
const BORDER_TOLERANCE = 40
const BORDER_UNIFORM_SHARE = 0.98

/**
 * The picture inside plain edge bands (white pillarbox strips, a one-colour frame
 * line): from each side, drop rows/columns whose pixels nearly all match the line's
 * median colour. Without this a card-style photo shows white slivers in the circle.
 * `data` is RGBA, row-major, w×h.
 */
export function borderBox(data: ArrayLike<number>, w: number, h: number): Box {
  const uniform = (start: number, step: number, count: number) => {
    const ch: number[][] = [[], [], []]
    for (let i = 0; i < count; i++) {
      const o = (start + i * step) * 4
      for (let c = 0; c < 3; c++) ch[c].push(data[o + c])
    }
    const med = ch.map((v) => [...v].sort((a, b) => a - b)[v.length >> 1])
    let close = 0
    for (let i = 0; i < count; i++) {
      if (ch.every((v, c) => Math.abs(v[i] - med[c]) <= BORDER_TOLERANCE)) close++
    }
    return close >= count * BORDER_UNIFORM_SHARE
  }
  const maxX = Math.floor(w * BORDER_MAX_TRIM)
  const maxY = Math.floor(h * BORDER_MAX_TRIM)
  let left = 0
  while (left < maxX && uniform(left, w, h)) left++
  let right = 0
  while (right < maxX && uniform(w - 1 - right, w, h)) right++
  let top = 0
  while (top < maxY && uniform(top * w, 1, w)) top++
  let bottom = 0
  while (bottom < maxY && uniform((h - 1 - bottom) * w, 1, w)) bottom++
  return { x: left, y: top, w: w - left - right, h: h - top - bottom }
}

/** Side of the small copy the border scan reads (full-size photos are too slow to scan). */
const SCAN_SIDE = 256

/** First encoding at or under maxBytes, trying qualities high → low (else the smallest). */
export async function encodeUnder(
  encode: (quality: number) => Promise<Blob | null>,
  maxBytes = AVATAR_MAX_BYTES,
): Promise<Blob | null> {
  let smallest: Blob | null = null
  for (const q of QUALITIES) {
    const blob = await encode(q)
    if (!blob) continue
    if (blob.size <= maxBytes) return blob
    if (!smallest || blob.size < smallest.size) smallest = blob
  }
  return smallest
}

async function decode(file: File): Promise<CanvasImageSource & { width: number; height: number }> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' })
    } catch {
      // Fall through to <img> (older Safari rejects the options bag).
    }
  }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return Object.assign(img, { width: img.naturalWidth, height: img.naturalHeight })
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** borderBox on a small copy, scaled back to the image's pixels (whole image if the scan fails). */
function scanBorders(img: CanvasImageSource & { width: number; height: number }): Box {
  const whole = { x: 0, y: 0, w: img.width, h: img.height }
  const k = Math.min(1, SCAN_SIDE / Math.max(img.width, img.height))
  const sw = Math.max(1, Math.round(img.width * k))
  const sh = Math.max(1, Math.round(img.height * k))
  const scan = document.createElement('canvas')
  scan.width = sw
  scan.height = sh
  const ctx = scan.getContext('2d', { willReadFrequently: true })
  if (!ctx) return whole
  try {
    ctx.drawImage(img, 0, 0, sw, sh)
    const b = borderBox(ctx.getImageData(0, 0, sw, sh).data, sw, sh)
    const x = Math.floor(b.x / k)
    const y = Math.floor(b.y / k)
    return {
      x,
      y,
      w: Math.min(img.width - x, Math.ceil(b.w / k)),
      h: Math.min(img.height - y, Math.ceil(b.h / k)),
    }
  } catch {
    return whole
  }
}

export class AvatarImageError extends Error {
  constructor(public code: 'not_image' | 'too_large') {
    super(code)
  }
}

/**
 * Returns a square JPEG File ready for setProfileImage. If the browser can't
 * decode the photo, the original is passed through when Clerk would accept it.
 */
export async function shrinkAvatarImage(file: File): Promise<File> {
  if (file.type && !file.type.startsWith('image/')) throw new AvatarImageError('not_image')

  let img: Awaited<ReturnType<typeof decode>>
  try {
    img = await decode(file)
  } catch {
    if (CLERK_TYPES.includes(file.type) && file.size <= CLERK_MAX_BYTES) return file
    throw new AvatarImageError(file.size > CLERK_MAX_BYTES ? 'too_large' : 'not_image')
  }

  const box = scanBorders(img)
  const crop = squareCrop(box.w, box.h)
  const { side, out } = crop
  const sx = box.x + crop.sx
  const sy = box.y + crop.sy
  const canvas = document.createElement('canvas')
  canvas.width = out
  canvas.height = out
  const ctx = canvas.getContext('2d')
  if (!ctx) return file
  ctx.fillStyle = '#fff' // transparent PNGs would turn black as JPEG
  ctx.fillRect(0, 0, out, out)
  ctx.drawImage(img, sx, sy, side, side, 0, 0, out, out)
  if ('close' in img && typeof img.close === 'function') img.close()

  const blob = await encodeUnder(
    (q) => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', q)),
  )
  if (!blob || blob.size > CLERK_MAX_BYTES) throw new AvatarImageError('too_large')
  return new File([blob], 'avatar.jpg', { type: 'image/jpeg' })
}
