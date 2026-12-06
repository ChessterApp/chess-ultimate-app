import { NextResponse } from 'next/server'

// Which commit this deployment serves. Vercel sets VERCEL_GIT_COMMIT_SHA; the VPS
// standalone build gets NEXT_PUBLIC_BUILD_SHA from `git rev-parse HEAD` in next.config.
export function GET() {
  const sha = process.env.VERCEL_GIT_COMMIT_SHA || process.env.NEXT_PUBLIC_BUILD_SHA || null
  return NextResponse.json({ sha }, { headers: { 'Cache-Control': 'no-store' } })
}
