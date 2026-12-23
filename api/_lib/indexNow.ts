/**
 * Zero-dependency, 100% non-blocking IndexNow notification helper.
 *
 * Uses native `fetch` with a strict 2000ms AbortController timeout so catalog
 * revalidation is never delayed or broken if IndexNow is unreachable or if
 * `process.env.INDEXNOW_KEY` is not configured yet.
 */

import { resolveCanonicalOrigin } from './seoAeoContent.js';

export interface IndexNowNotificationResult {
  submitted: boolean;
  reason?: 'missing_key' | 'empty_urls' | 'http_error' | 'network_error';
  status?: number;
  urlCount: number;
}

const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
const INDEXNOW_TIMEOUT_MS = 2000;
const MAX_URLS_PER_BATCH = 500;

const VALID_INDEXNOW_KEY_RE = /^[a-zA-Z0-9-]{8,128}$/;
const EMBEDDED_HEX_KEY_RE = /\b([a-fA-F0-9]{32,128})\b/;

export function getConfiguredIndexNowKey(): string {
  if (typeof process === 'undefined' || !process.env) return '';
  const raw = String(process.env.INDEXNOW_KEY || '').trim();
  if (!raw) return '';
  if (VALID_INDEXNOW_KEY_RE.test(raw)) return raw;
  const embeddedHex = raw.match(EMBEDDED_HEX_KEY_RE);
  if (embeddedHex && VALID_INDEXNOW_KEY_RE.test(embeddedHex[1])) {
    return embeddedHex[1];
  }
  return '';
}

export async function notifyIndexNow(
  urls: string[],
  originOverride?: string
): Promise<IndexNowNotificationResult> {
  const key = getConfiguredIndexNowKey();
  if (!key) {
    return { submitted: false, reason: 'missing_key', urlCount: 0 };
  }

  const origin = (originOverride || resolveCanonicalOrigin()).replace(/\/+$/, '');
  let host = 'dulzara.vercel.app';
  try {
    host = new URL(origin).host;
  } catch {
    host = 'dulzara.vercel.app';
  }

  const uniqueUrls = Array.from(
    new Set(
      (Array.isArray(urls) ? urls : [])
        .map((u) => String(u || '').trim())
        .filter((u) => u.startsWith(`${origin}/`) || u === origin)
    )
  ).slice(0, MAX_URLS_PER_BATCH);

  if (uniqueUrls.length === 0) {
    return { submitted: false, reason: 'empty_urls', urlCount: 0 };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), INDEXNOW_TIMEOUT_MS);

  try {
    const response = await fetch(INDEXNOW_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({
        host,
        key,
        keyLocation: `${origin}/indexnow-key.txt`,
        urlList: uniqueUrls,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (response.ok || response.status === 200 || response.status === 202) {
      return {
        submitted: true,
        status: response.status,
        urlCount: uniqueUrls.length,
      };
    }

    return {
      submitted: false,
      reason: 'http_error',
      status: response.status,
      urlCount: uniqueUrls.length,
    };
  } catch {
    clearTimeout(timer);
    return {
      submitted: false,
      reason: 'network_error',
      urlCount: uniqueUrls.length,
    };
  }
}
