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

export interface Schedule {
  id: string;
  url: string;
  keepTerms: string[];
  checkLinks: boolean;
  lighthouse: boolean;
  frequency: "daily" | "weekly";
  email: string;
  /** Whether the address clicked Cloudflare's confirmation link. null when unknown. */
  confirmed?: boolean | null;
  createdAt: string;
}

/** Unlocks email reports in this browser with the owner code. Returns an error message or null. */
export async function unlock(code: string): Promise<string | null> {
  try {
    const res = await fetch("/api/unlock", { method: "POST", headers: { ...HEADERS, "Content-Type": "application/json" }, body: JSON.stringify({ code: code.trim() }) });
    if (res.ok) return null;
    return ((await res.json()) as { error?: string }).error ?? "That owner code did not work.";
  } catch {
    return "The checker's server did not answer. Try again.";
  }
}

/** The saved email schedules, or null when this browser has not opened the private link. */
export async function listSchedules(): Promise<Schedule[] | null> {
  try {
    const res = await fetch("/api/schedules", { headers: HEADERS });
    if (!res.ok) return null;
    return ((await res.json()) as { schedules: Schedule[] }).schedules;
  } catch {
    return null;
  }
}

export async function saveSchedule(body: Omit<Schedule, "id" | "createdAt" | "confirmed">): Promise<{ error?: string; schedule?: Schedule; replaced?: boolean }> {
  try {
    const res = await fetch("/api/schedules", { method: "POST", headers: { ...HEADERS, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (res.status === 403) return { error: "Enter the owner code to save email reports in this browser." };
    const json = (await res.json()) as { error?: string; schedule?: Schedule; replaced?: boolean };
    return json.error ? { error: json.error } : { schedule: json.schedule, replaced: json.replaced };
  } catch {
    return { error: "The checker's server did not answer. Try again." };
  }
}

export async function deleteSchedule(id: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/schedules?${new URLSearchParams({ id })}`, { method: "DELETE", headers: HEADERS });
    return res.ok;
  } catch {
    return false;
  }
}

/** Accepts what people type: "example.com", "www.example.com/en-ca", or a full URL. */
export function normalizeUrl(input: string): string {
  const text = input.trim();
  if (!text) return text;
  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text.replace(/^\/+/, "")}`;
  try {
    return new URL(withProtocol).href;
  } catch {
    return withProtocol;
  }
}

/** The same address with "www." added, or null if it already has a subdomain. */
export function withWww(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname.split(".").length !== 2) return null;
    u.hostname = `www.${u.hostname}`;
    return u.href;
  } catch {
    return null;
  }
}
