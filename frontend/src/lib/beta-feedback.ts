/**
 * Beta-tester feedback (Android closed test): the limits and parsing shared by
 * the public /beta-feedback form, POST /api/beta-feedback and the
 * /super-admin/feedback list. Plain functions only — safe on client and server.
 */

export const FEEDBACK_TYPES = ['bug', 'idea', 'general'] as const;
export type FeedbackType = (typeof FEEDBACK_TYPES)[number];

export const FEEDBACK_STATUSES = ['new', 'seen', 'done'] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const MAX_MESSAGE_LENGTH = 2000;
export const MAX_SCREENSHOTS = 3;
export const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;
export const FEEDBACK_BUCKET = 'beta-feedback';
/** Hidden field real people never fill in. */
export const HONEYPOT_FIELD = 'website';

/** Accepted screenshot types → storage file extension. */
export const SCREENSHOT_TYPES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

export type DeviceInfo = {
  appVersion?: string;
  androidVersion?: string;
  deviceModel?: string;
  screen?: string;
  viewport?: string;
  userAgent?: string;
};

const DEVICE_KEYS: (keyof DeviceInfo)[] = [
  'appVersion',
  'androidVersion',
  'deviceModel',
  'screen',
  'viewport',
  'userAgent',
];
const MAX_DEVICE_VALUE = 300;

export type BetaFeedbackRow = {
  id: string;
  created_at: string;
  type: FeedbackType;
  rating: number | null;
  message: string;
  email: string | null;
  clerk_id: string | null;
  device_info: DeviceInfo;
  screenshot_paths: string[];
  status: FeedbackStatus;
};

export function isFeedbackType(value: unknown): value is FeedbackType {
  return FEEDBACK_TYPES.includes(value as FeedbackType);
}

export function isFeedbackStatus(value: unknown): value is FeedbackStatus {
  return FEEDBACK_STATUSES.includes(value as FeedbackStatus);
}

export function isValidEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/**
 * Device details from the user agent. The app version comes from an
 * `app_version` query param or a `Chesster/x.y.z` UA token, when the app sets one.
 */
export function parseDeviceInfo(userAgent: string, search = ''): DeviceInfo {
  const info: DeviceInfo = { userAgent };
  const appVersion =
    new URLSearchParams(search).get('app_version') ?? /\bChesster(?:App)?\/([\w.-]+)/i.exec(userAgent)?.[1];
  if (appVersion) info.appVersion = appVersion;
  const android = /Android\s+([\d.]+)(?:;\s*([^;)]+?))?(?:\s+Build\/[^;)]*)?(?:;|\))/.exec(userAgent);
  if (android) {
    info.androidVersion = android[1];
    // Chrome's reduced UA reports the model as a literal "K".
    if (android[2] && android[2].trim() !== 'K') info.deviceModel = android[2].trim();
  }
  return info;
}

/** Keep only known device fields as short strings (the client is untrusted). */
export function sanitizeDeviceInfo(raw: unknown): DeviceInfo {
  const out: DeviceInfo = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const key of DEVICE_KEYS) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value === 'string' && value) out[key] = value.slice(0, MAX_DEVICE_VALUE);
  }
  return out;
}
