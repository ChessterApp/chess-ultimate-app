/**
 * Shrink a picked photo before it goes to Clerk's setProfileImage.
 *
 * Clerk rejects files over 10 MB, and a full-resolution iPhone photo (HEIC
 * transcoded to JPEG by the picker) often is. We center-crop to a square, cap
 * the side at AVATAR_MAX_SIDE and re-encode as JPEG under AVATAR_MAX_BYTES, so
 * any photo uploads whatever its original size.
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

  const { sx, sy, side, out } = squareCrop(img.width, img.height)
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
