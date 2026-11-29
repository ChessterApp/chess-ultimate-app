'use client'

import { useEffect } from 'react'
import { useAuth } from '@clerk/nextjs'
import { setCacheUser, setTokenGetter } from './queryCache'
import { useCacheUser } from './useCachedQuery'

/**
 * Mounted once in the app shell: ties the data cache to the signed-in user
 * (cleared on sign-out / user switch) and gives `prefetch` a token getter.
 */
export function CacheAuthSync() {
  const { getToken } = useAuth()
  const user = useCacheUser()

  useEffect(() => {
    setTokenGetter(() => getToken())
  }, [getToken])

  useEffect(() => {
    if (user !== undefined) setCacheUser(user)
  }, [user])

  return null
}
