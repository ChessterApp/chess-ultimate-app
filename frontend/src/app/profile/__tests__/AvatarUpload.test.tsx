// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import en from '../../../../messages/en.json'

const setProfileImage = vi.fn()
const reload = vi.fn()
const shrink = vi.fn()

vi.mock('@clerk/nextjs', () => ({ useUser: () => ({ user: { setProfileImage, reload } }) }))
vi.mock('@/lib/avatarImage', async (orig) => ({
  ...(await orig<typeof import('@/lib/avatarImage')>()),
  shrinkAvatarImage: (f: File) => shrink(f),
}))

import AvatarUpload from '../AvatarUpload'
import { AvatarImageError } from '@/lib/avatarImage'

const renderIt = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <AvatarUpload>
        <span>photo</span>
      </AvatarUpload>
    </NextIntlClientProvider>,
  )

const pick = (file: File) =>
  fireEvent.change(screen.getByTestId('avatar-file-input'), { target: { files: [file] } })

beforeEach(() => {
  setProfileImage.mockReset().mockResolvedValue({})
  reload.mockReset().mockResolvedValue({})
  shrink.mockReset()
})
afterEach(cleanup)

describe('AvatarUpload', () => {
  it('tapping the avatar opens the photo picker', () => {
    renderIt()
    const input = screen.getByTestId('avatar-file-input') as HTMLInputElement
    const click = vi.spyOn(input, 'click')
    fireEvent.click(screen.getByRole('button', { name: en.profile.changePhoto }))
    expect(click).toHaveBeenCalledTimes(1)
    expect(input.accept).toBe('image/*')
  })

  it('uploads the shrunk photo to Clerk and refreshes the user', async () => {
    const original = new File(['x'], 'IMG_0001.jpg', { type: 'image/jpeg' })
    const shrunk = new File(['y'], 'avatar.jpg', { type: 'image/jpeg' })
    shrink.mockResolvedValue(shrunk)
    renderIt()
    pick(original)
    await waitFor(() => expect(reload).toHaveBeenCalled())
    expect(shrink).toHaveBeenCalledWith(original)
    expect(setProfileImage).toHaveBeenCalledWith({ file: shrunk })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: en.profile.changePhoto }).hasAttribute('disabled')).toBe(false)
  })

  it('shows a readable error when Clerk rejects the upload', async () => {
    shrink.mockImplementation(async (f: File) => f)
    setProfileImage.mockRejectedValue(new Error('form_param_file_too_large'))
    renderIt()
    pick(new File(['x'], 'a.jpg', { type: 'image/jpeg' }))
    expect((await screen.findByRole('alert')).textContent).toBe(en.profile.photoUploadFailed)
  })

  it('tells the user when the file is not a photo', async () => {
    shrink.mockRejectedValue(new AvatarImageError('not_image'))
    renderIt()
    pick(new File(['x'], 'a.pdf', { type: 'application/pdf' }))
    expect((await screen.findByRole('alert')).textContent).toBe(en.profile.photoNotImage)
    expect(setProfileImage).not.toHaveBeenCalled()
  })
})
