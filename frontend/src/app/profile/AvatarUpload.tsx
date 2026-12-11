'use client'

import { useUser } from '@clerk/nextjs'
import { useTranslations } from 'next-intl'
import { useRef, useState, type ReactNode } from 'react'
import { Camera, Loader2 } from 'lucide-react'
import { AvatarImageError, shrinkAvatarImage } from '@/lib/avatarImage'

/**
 * Wraps the profile avatar so tapping it opens the photo picker and uploads the
 * picked photo to Clerk (shrunk first, so large phone photos don't hit Clerk's
 * 10 MB limit).
 */
export default function AvatarUpload({
  children,
  square = false,
}: {
  children: ReactNode
  /** The composited avatar is a rounded square, the plain photo a circle. */
  square?: boolean
}) {
  const { user } = useUser()
  const t = useTranslations('profile')
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // picking the same photo again still fires change
    if (!file || !user) return
    setBusy(true)
    setError(null)
    try {
      const shrunk = await shrinkAvatarImage(file)
      await user.setProfileImage({ file: shrunk })
      await user.reload()
    } catch (err) {
      setError(
        err instanceof AvatarImageError && err.code === 'not_image'
          ? t('photoNotImage')
          : t('photoUploadFailed'),
      )
    } finally {
      setBusy(false)
    }
  }

  const round = square ? 'rounded-2xl' : 'rounded-full'

  return (
    <div className="shrink-0 flex flex-col items-center">
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        aria-label={t('changePhoto')}
        aria-busy={busy}
        className={`relative ${round} focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-gray-900`}
      >
        {children}
        {busy && (
          <span className={`absolute inset-0 flex items-center justify-center ${round} bg-black/40`}>
            <Loader2 className="h-6 w-6 animate-spin text-white" aria-hidden />
          </span>
        )}
        <span className="absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-gray-900 text-white shadow">
          <Camera className="h-3.5 w-3.5" aria-hidden />
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={onPick}
        data-testid="avatar-file-input"
      />
      {error && (
        <p role="alert" className="mt-1 max-w-[7rem] text-center text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  )
}
