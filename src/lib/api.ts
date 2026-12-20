// src/lib/api.ts
// Browser calls to the Worker. Every request carries the X-Requested-With header
// that the Worker requires.

import { parsePage } from "./parse";
import type { PageFacts } from "./types";

const HEADERS = { "X-Requested-With": "localization-checker" };

export interface PageResult {
  facts: PageFacts | null;
  error?: string;
  blocked?: boolean;
}

interface PageResponse {
  requestedUrl?: string;
  url?: string;
  status?: number;
  blocked?: boolean;
  truncated?: boolean;
  html?: string;
  error?: string;
}

export async function loadPage(url: string, lang?: string): Promise<PageResult> {
  const query = new URLSearchParams({ url });
  if (lang) query.set("lang", lang);
  let body: PageResponse;
  try {
    const res = await fetch(`/api/page?${query}`, { headers: HEADERS });
    body = (await res.json()) as PageResponse;
  } catch {
    return { facts: null, error: "The checker's server did not answer. Check your connection and try again." };
  }
  if (body.error || body.html === undefined) return { facts: null, error: body.error ?? "The page could not be loaded." };
  if (body.blocked) {
    return {
      facts: null,
      blocked: true,
      error: `The site blocked the checker with a bot challenge (HTTP ${body.status}). Paste the page's HTML instead.`,
    };
  }
  return { facts: parsePage(body.html, body.url ?? url, body.requestedUrl ?? url, body.status ?? 0) };
}

/** Parse HTML the user pasted, for pages that block the checker. */
export function pastedPage(html: string, url: string): PageFacts {
  return parsePage(html, url, url, 200);
}

export async function linkStatus(url: string): Promise<number> {
  try {
    const res = await fetch(`/api/status?${new URLSearchParams({ url })}`, { headers: HEADERS });
    const body = (await res.json()) as { status?: number };
    return body.status ?? 0;
  } catch {
    return 0;
  }
}

/** Run tasks with at most `limit` at a time, in order. */
export async function pool<T, R>(items: T[], limit: number, task: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}
