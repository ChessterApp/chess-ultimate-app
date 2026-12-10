import createNextIntlPlugin from 'next-intl/plugin';
import crypto from 'crypto';
import { execSync } from 'child_process';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

// Generate a unique build-time hash for cache-busting static assets.
// This changes on every build, forcing browsers to refetch piece images
// even if they have stale cached responses from before CORP headers were added.
const ASSET_VERSION = crypto.randomBytes(8).toString('hex');

// Commit being built, served by /api/version. Vercel exposes it as an env var; a VPS
// build reads it from git. Empty when neither is available (e.g. a tarball build).
function buildSha(): string {
    if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA;
    try {
        return execSync('git rev-parse HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
        return '';
    }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
    output: process.env.VERCEL ? undefined : ('standalone' as const),
    // PostHog API paths end in a trailing slash (/ingest/e/); don't redirect them.
    skipTrailingSlashRedirect: true,
    productionBrowserSourceMaps: process.env.ENABLE_SOURCE_MAPS === 'true',
    experimental: {
        // Client router cache: revisiting a section within 30 s (dynamic) / 3 min
        // (static or fully prefetched, e.g. PrefetchLink) reuses its RSC payload
        // instead of a server round trip. Mutations that change server-rendered
        // data still call router.refresh().
        staleTimes: {
            dynamic: 30,
            static: 180,
        },
    },
    env: {
        // Expose build hash to client-side code for cache-busting query params
        NEXT_PUBLIC_ASSET_VERSION: ASSET_VERSION,
        NEXT_PUBLIC_BUILD_SHA: buildSha(),
    },
    async rewrites() {
        const backendUrl = process.env.VERCEL
            ? 'https://api.chesster.io'
            : 'http://localhost:5001';
        const rules = [
            { source: '/api/openings/:path*', destination: `${backendUrl}/api/openings/:path*` },
            { source: '/api/chat/analysis', destination: `${backendUrl}/api/chat/analysis` },
            { source: '/api/chat/analysis/stream', destination: `${backendUrl}/api/chat/analysis/stream` },
            { source: '/api/chat/history/:path*', destination: `${backendUrl}/api/chat/history/:path*` },
            { source: '/api/courses/:path*', destination: `${backendUrl}/api/courses/:path*` },
            { source: '/api/learn/:path*', destination: `${backendUrl}/api/learn/:path*` },
            { source: '/api/puzzles/:path*', destination: `${backendUrl}/api/puzzles/:path*` },
            { source: '/api/puzzlerush/:path*', destination: `${backendUrl}/api/puzzlerush/:path*` },
            { source: '/api/opponent/:path*', destination: `${backendUrl}/api/opponent/:path*` },
            { source: '/api/maia/:path*', destination: `${backendUrl}/api/maia/:path*` },
            { source: '/api/user/:path*', destination: `${backendUrl}/api/user/:path*` },
            { source: '/api/scoresheet/:path*', destination: `${backendUrl}/api/scoresheet/:path*` },
            { source: '/api/games', destination: `${backendUrl}/api/games` },
            { source: '/api/games/:path*', destination: `${backendUrl}/api/games/:path*` },
            { source: '/api/databases', destination: `${backendUrl}/api/databases` },
            { source: '/api/databases/:path*', destination: `${backendUrl}/api/databases/:path*` },
            { source: '/api/super-admin/:path*', destination: `${backendUrl}/api/super-admin/:path*` },
        ];
        // Rewrite @powersync/ to powersync/ (Vercel doesn't serve @-prefixed dirs from public/)
        const powersyncRewrite = { source: '/@powersync/:path*', destination: '/powersync/:path*' };
        // PostHog reverse proxy (first-party /ingest so ad blockers don't drop events).
        // The static rule MUST come first or /ingest/:path* swallows it.
        const posthogRewrites = [
            { source: '/ingest/static/:path*', destination: 'https://us-assets.i.posthog.com/static/:path*' },
            { source: '/ingest/:path*', destination: 'https://us.i.posthog.com/:path*' },
        ];
        // On Vercel, use beforeFiles so rewrites run before Next.js file resolution
        if (process.env.VERCEL) {
            return { beforeFiles: [...posthogRewrites, ...rules, powersyncRewrite], afterFiles: [], fallback: [] };
        }
        return [...posthogRewrites, ...rules, powersyncRewrite];
    },
    async redirects() {
        return [
            {
                source: '/analyze',
                destination: '/position',
                permanent: true,
            },
            {
                source: '/debut',
                destination: '/database',
                permanent: true,
            },
            {
                source: '/puzzle/rush',
                destination: '/games/puzzlerush',
                permanent: true,
            },
            {
                source: '/debut/:path*',
                destination: '/database/:path*',
                permanent: true,
            },
        ];
    },
    headers() {
        const headers = [
            {
                // Global security headers for all routes
                source: '/:path*',
                headers: SECURITY_HEADERS,
            },
            {
                // ECO opening tables (~5 MB, change only with a data update):
                // reuse for a day, refresh in the background for a week.
                source: '/data/eco/:file*',
                headers: [
                    {
                        key: 'Cache-Control',
                        value: 'public, max-age=86400, stale-while-revalidate=604800',
                    },
                ],
            },
            {
                // ISR pages - Cache for 1 hour with stale-while-revalidate
                source: '/',
                headers: [
                    {
                        key: 'Cache-Control',
                        value: 'public, s-maxage=3600, stale-while-revalidate=7200',
                    },
                ],
            },
            {
                // COEP only on pages that use SharedArrayBuffer (chess engine)
                source: '/game/:path*',
                headers: ENGINE_HEADERS,
            },
            {
                source: '/position/:path*',
                headers: ENGINE_HEADERS,
            },
            {
                source: '/puzzle/:path*',
                headers: ENGINE_HEADERS,
            },
            {
                source: '/database/:path*',
                headers: ENGINE_HEADERS,
            },
            {
                source: '/play/:path*',
                headers: ENGINE_HEADERS,
            },
            {
                // Worker is a separate browsing context under COEP — needs both COEP + CORP
                source: '/maia-worker.js',
                headers: [
                    {
                        key: 'Cross-Origin-Embedder-Policy',
                        value: 'require-corp',
                    },
                    {
                        key: 'Cross-Origin-Resource-Policy',
                        value: 'same-origin',
                    },
                ],
            },
            {
                // ORT runtime files — the threaded .mjs spawns sub-workers (pthreads)
                // which are also browsing contexts needing COEP, plus CORP for COEP parent
                source: '/ort/:path*',
                headers: [
                    {
                        key: 'Cross-Origin-Embedder-Policy',
                        value: 'require-corp',
                    },
                    {
                        key: 'Cross-Origin-Resource-Policy',
                        value: 'same-origin',
                    },
                    {
                        // Content-hashed runtime — safe to cache forever.
                        key: 'Cache-Control',
                        value: 'public, max-age=31536000, immutable',
                    },
                ],
            },
            {
                // Maia model files need CORP header when COEP is enabled
                source: '/maia3/:path*',
                headers: [
                    {
                        key: 'Cross-Origin-Resource-Policy',
                        value: 'same-origin',
                    },
                    {
                        // Model filename is version-keyed (…_int8.onnx); cache forever
                        // so the ~24MB download survives deploys and revisits.
                        key: 'Cache-Control',
                        value: 'public, max-age=31536000, immutable',
                    },
                ],
            },
            {
                // Other static assets (engines, etc.) — long cache is fine
                source: '/static/:path*',
                headers: ENGINE_HEADERS.concat(
                    {
                        key: 'Cache-Control',
                        value: 'public, max-age=2592000',
                    },
                    {
                        key: 'Cross-Origin-Resource-Policy',
                        value: 'same-origin',
                    },
                ),
            },
            {
                // Static piece images — override the generic /static/* cache policy.
                // Use shorter max-age with must-revalidate instead of immutable,
                // so header changes (like adding CORP) take effect on revalidation.
                // This MUST come after /static/:path* to win the Cache-Control conflict.
                source: '/static/pieces/:path*',
                headers: [
                    {
                        key: 'Cache-Control',
                        value: 'public, max-age=604800, must-revalidate',
                    },
                ],
            },
            {
                // All Next.js assets need CORP header when COEP is enabled
                source: '/_next/:path*',
                headers: [
                    {
                        key: 'Cross-Origin-Resource-Policy',
                        value: 'same-origin',
                    },
                ],
            },
            {
                // Lottie animations need CORP header when COEP is enabled
                source: '/animations/:path*',
                headers: [
                    {
                        key: 'Cross-Origin-Resource-Policy',
                        value: 'same-origin',
                    },
                ],
            },
            {
                // Service worker must never be cached (always fetch fresh copy)
                source: '/sw.js',
                headers: [
                    {
                        key: 'Cache-Control',
                        value: 'no-store, no-cache, must-revalidate, max-age=0',
                    },
                ],
            },
            {
                // PWA manifest is built per-tenant from the Host header — the
                // same browser visiting two tenants must NOT share a cached
                // manifest, or installing the second tenant would show the
                // first tenant's name/icon.
                source: '/manifest.webmanifest',
                headers: [
                    { key: 'Vary', value: 'Host' },
                    { key: 'Cache-Control', value: 'public, max-age=60' },
                ],
            },
        ];

        return headers;
    },
};

const ENGINE_HEADERS = [
    {
        key: 'Cross-Origin-Embedder-Policy',
        value: 'credentialless',
    },
    {
        key: 'Cross-Origin-Opener-Policy',
        value: 'same-origin',
    },
];

const SECURITY_HEADERS = [
    {
        key: 'X-Frame-Options',
        value: 'DENY',
    },
    {
        key: 'X-Content-Type-Options',
        value: 'nosniff',
    },
    {
        key: 'Content-Security-Policy',
        value: [
            "default-src 'self'",
            "script-src 'self' 'unsafe-eval' 'unsafe-inline' *.clerk.accounts.dev https://clerk.chesster.io https://challenges.cloudflare.com https://*.posthog.com",
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data: blob: https://lichess1.org https://images.clerk.dev https://img.clerk.com https://qtzujwiqzbgyhdgulvcd.supabase.co https://*.supabase.co",
            "font-src 'self' data:",
            "connect-src 'self' https://chesster.io https://*.chesster.io https://qtzujwiqzbgyhdgulvcd.supabase.co https://*.supabase.co https://*.clerk.accounts.dev https://clerk.chesster.io https://img.clerk.com https://www.chessdb.cn https://generativelanguage.googleapis.com wss://generativelanguage.googleapis.com wss://stt-rt.soniox.com wss://*.supabase.co https://*.posthog.com https://*.powersync.journeyapps.com wss://*.powersync.journeyapps.com",
            "frame-src 'self' https://*.clerk.accounts.dev https://challenges.cloudflare.com https://www.youtube.com https://www.youtube-nocookie.com",
            "worker-src 'self' blob:",
            "child-src 'self' blob:",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
            "frame-ancestors 'none'",
        ].join('; '),
    },
];

export default withNextIntl(nextConfig);
