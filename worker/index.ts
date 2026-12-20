// worker/index.ts
// Cloudflare Worker for the Localization Checker. It serves the static Next.js
// export from ./out and answers two API routes, because browsers cannot read
// other sites' HTML directly (CORS):
//   GET /api/page?url=...&lang=fr-FR  -> the page's HTML, final URL, and status
//   GET /api/status?url=...           -> the HTTP status of a link
// The Worker only fetches. All checks run in the browser.

interface Env {
  ASSETS: Fetcher;
  /** The private key in the sign-in link. When it is not set (local dev), the site is open. */
  ACCESS_KEY?: string;
  /** Saved email schedules, all in one KV key ("schedules") so a save shows at once. */
  SCHEDULES?: KVNamespace;
  /** Sends the report emails. It can send only to addresses verified in Email Routing. */
  EMAIL?: SendEmail;
  /** The token the Mac runner sends as "Authorization: Bearer <token>". */
  RUNNER_TOKEN?: string;
  /** The address for schedules saved before each one had its own. A secret. */
  REPORT_TO?: string;
  /** Cloudflare API token that can only read and add Email Routing addresses. */
  CF_EMAIL_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  REPORT_FROM?: string;
  LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

const MAX_BYTES = 4 * 1024 * 1024; // 4 MB of HTML is far more than any real page
const TIMEOUT_MS = 20_000;
const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 LocalizationChecker/1.0";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Only public http(s) URLs on standard ports. Blocks localhost and private IP ranges. */
function safeTarget(raw: string | null): URL | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.port && url.port !== "80" && url.port !== "443") return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const [a, b] = host.split(".").map(Number);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224) return null;
  }
  if (host.includes(":")) return null; // IPv6 literals: not needed for public sites
  return url;
}

/** Same-origin requests from the app only, so the Worker is not an open proxy. */
function fromApp(request: Request): boolean {
  if (request.headers.get("X-Requested-With") !== "localization-checker") return false;
  const origin = request.headers.get("Origin");
  if (!origin) return true; // same-origin GET requests often omit Origin
  return new URL(origin).host === new URL(request.url).host;
}

function looksBlocked(status: number, html: string): boolean {
  if (status !== 403 && status !== 429 && status !== 503) return false;
  return /just a moment|cf-chl|challenge-platform|captcha|access denied|attention required|perimeterx|datadome/i.test(html.slice(0, 20000));
}

async function readCapped(response: Response, charset: string): Promise<{ text: string; truncated: boolean }> {
  if (!response.body) return { text: "", truncated: false };
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      truncated = true;
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(chunks.reduce((n, c) => n + c.byteLength, 0));
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.byteLength;
  }
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(charset);
  } catch {
    decoder = new TextDecoder();
  }
  return { text: decoder.decode(all), truncated };
}

async function getPage(target: URL, lang: string | null): Promise<Response> {
  let upstream: Response;
  try {
    upstream = await fetch(target.href, {
      redirect: "follow",
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "Accept-Language": lang ? `${lang},${lang.split("-")[0]};q=0.9` : "en-US,en;q=0.9",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    const message = err instanceof Error && err.name === "TimeoutError" ? "The page took longer than 20 seconds to respond." : "The page could not be reached.";
    return json({ error: message }, 502);
  }
  const type = upstream.headers.get("Content-Type") ?? "";
  if (!/html|xml/i.test(type)) {
    await upstream.body?.cancel();
    return json({ error: `The URL returned ${type || "an unknown file type"}, not a web page.`, status: upstream.status, url: upstream.url }, 422);
  }
  const charset = /charset=([\w-]+)/i.exec(type)?.[1] ?? "utf-8";
  const { text, truncated } = await readCapped(upstream, charset);
  return json({
    requestedUrl: target.href,
    url: upstream.url || target.href,
    status: upstream.status,
    blocked: looksBlocked(upstream.status, text),
    truncated,
    html: text,
  });
}

async function getStatus(target: URL): Promise<Response> {
  const attempt = (method: string) =>
    fetch(target.href, { method, redirect: "follow", headers: { "User-Agent": BROWSER_UA }, signal: AbortSignal.timeout(10_000) });
  try {
    let res = await attempt("HEAD");
    // Many shops refuse HEAD requests from bots, so try a normal GET before trusting the answer.
    if (res.status === 403 || res.status === 405 || res.status === 501) {
      res = await attempt("GET");
      await res.body?.cancel();
    }
    return json({ url: target.href, status: res.status });
  } catch {
    return json({ url: target.href, status: 0 });
  }
}

interface Schedule {
  id: string;
  url: string;
  keepTerms: string[];
  checkLinks: boolean;
  lighthouse: boolean;
  frequency: "daily" | "weekly";
  /** Where this report goes. Cloudflare sends only to addresses that confirmed. */
  email: string;
  createdAt: string;
}

const EMAIL_RE = /^[^\s@<>",;]{1,64}@[^\s@<>",;]{1,255}\.[a-z]{2,}$/i;

/** Email Routing addresses on the account, lower-cased, with whether each confirmed. */
async function recipients(env: Env): Promise<Map<string, boolean> | null> {
  if (!env.CF_EMAIL_TOKEN || !env.CF_ACCOUNT_ID) return null;
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/email/routing/addresses?per_page=50`, {
    headers: { Authorization: `Bearer ${env.CF_EMAIL_TOKEN}` },
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { result?: Array<{ email: string; verified?: string | null }> };
  return new Map((body.result ?? []).map((a) => [a.email.toLowerCase(), !!a.verified]));
}

/** Adds an address to Email Routing. Cloudflare then emails it a confirmation link. */
async function addRecipient(env: Env, email: string): Promise<boolean> {
  if (!env.CF_EMAIL_TOKEN || !env.CF_ACCOUNT_ID) return false;
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/email/routing/addresses`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.CF_EMAIL_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  return res.ok;
}

const MAX_SCHEDULES = 25;
const LIST_KEY = "schedules";

/** Reads the list. The first time, it moves the old one-key-per-schedule entries into it. */
async function readSchedules(kv: KVNamespace, fallbackEmail = ""): Promise<Schedule[]> {
  const stored = await kv.get<Schedule[]>(LIST_KEY, "json");
  if (stored) return stored.map((s) => ({ ...s, email: s.email || fallbackEmail }));
  const old = await kv.list({ prefix: "schedule:" });
  const items = (await Promise.all(old.keys.map((k) => kv.get<Schedule>(k.name, "json")))).filter((s): s is Schedule => !!s);
  await kv.put(LIST_KEY, JSON.stringify(items));
  await Promise.all(old.keys.map((k) => kv.delete(k.name)));
  return items;
}

/**
 * GET lists the schedules (app or Mac runner). POST saves one and DELETE
 * removes one (app only). Each schedule has its own address.
 */
async function schedules(request: Request, env: Env, url: URL): Promise<Response> {
  if (!env.SCHEDULES) return json({ error: "Schedules are not set up on this server." }, 501);
  if (!hasAccess(request, env)) return json({ error: "Open your private link first." }, 403);
  const runner = fromRunner(request, env);
  if (!runner && !fromApp(request)) return json({ error: "This API only answers the Localization Checker app." }, 403);

  if (request.method === "GET") {
    const items = await readSchedules(env.SCHEDULES, env.REPORT_TO);
    if (runner) return json({ schedules: items });
    const known = await recipients(env);
    return json({ schedules: items.map((s) => ({ ...s, confirmed: known?.get(s.email.toLowerCase()) ?? null })) });
  }
  if (runner) return json({ error: "The runner can only read schedules." }, 403);

  if (request.method === "DELETE") {
    const id = url.searchParams.get("id") ?? "";
    if (!/^[a-z0-9-]{8,40}$/.test(id)) return json({ error: "Unknown schedule." }, 400);
    const items = await readSchedules(env.SCHEDULES, env.REPORT_TO);
    await env.SCHEDULES.put(LIST_KEY, JSON.stringify(items.filter((s) => s.id !== id)));
    return json({ ok: true });
  }

  if (request.method === "POST") {
    let body: Partial<Schedule>;
    try {
      body = (await request.json()) as Partial<Schedule>;
    } catch {
      return json({ error: "Send JSON." }, 400);
    }
    const target = safeTarget(body.url ?? null);
    if (!target) return json({ error: "Enter a public http or https URL." }, 400);
    const email = String(body.email ?? "").trim();
    if (!EMAIL_RE.test(email)) return json({ error: "Enter the email address to send the report to." }, 400);
    const items = await readSchedules(env.SCHEDULES, env.REPORT_TO);
    // Saving the same page for the same address again replaces its old settings.
    const same = items.find((s) => s.url === target.href && s.email.toLowerCase() === email.toLowerCase());
    if (!same && items.length >= MAX_SCHEDULES) return json({ error: `You can save up to ${MAX_SCHEDULES} email reports. Stop one first.` }, 400);
    const schedule: Schedule = {
      id: same?.id ?? crypto.randomUUID(),
      url: target.href,
      keepTerms: (Array.isArray(body.keepTerms) ? body.keepTerms : []).map(String).map((t) => t.slice(0, 80)).slice(0, 50),
      checkLinks: body.checkLinks === true,
      lighthouse: body.lighthouse === true,
      frequency: body.frequency === "weekly" ? "weekly" : "daily",
      email,
      createdAt: new Date().toISOString(),
    };
    const known = await recipients(env);
    if (!known) return json({ error: "Email is not set up on this server." }, 501);
    let confirmed = known.get(email.toLowerCase());
    if (confirmed === undefined) {
      if (!(await addRecipient(env, email))) return json({ error: "Cloudflare would not add that address. Check it and try again." }, 502);
      confirmed = false;
    }
    await env.SCHEDULES.put(LIST_KEY, JSON.stringify([...items.filter((s) => s.id !== schedule.id), schedule]));
    return json({ schedule: { ...schedule, confirmed }, replaced: !!same });
  }
  return json({ error: "Use GET, POST, or DELETE." }, 405);
}

/** The Mac runner posts a finished report here, and the Worker emails it. */
async function sendReport(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return json({ error: "Use POST." }, 405);
  if (!fromRunner(request, env)) return json({ error: "Not allowed." }, 403);
  if (!env.EMAIL || !env.SCHEDULES) return json({ error: "Email is not set up on this server." }, 501);
  let body: { to?: string; subject?: string; html?: string; text?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Send JSON." }, 400);
  }
  if (!body.subject || !body.html || !body.text) return json({ error: "Send subject, html, and text." }, 400);
  // Mail goes only to an address that a saved schedule names.
  const to = body.to ?? env.REPORT_TO ?? "";
  const saved = await readSchedules(env.SCHEDULES, env.REPORT_TO);
  if (!saved.some((s) => s.email.toLowerCase() === to.toLowerCase())) return json({ error: "No saved report goes to that address." }, 400);
  try {
    const result = await env.EMAIL.send({
      from: { name: "Morning Readout", email: env.REPORT_FROM ?? "reports@morningreadout.com" },
      to,
      subject: body.subject.slice(0, 200),
      html: body.html,
      text: body.text,
    });
    return json({ ok: true, id: result.messageId });
  } catch (error) {
    return json({ error: `Cloudflare did not send the email: ${(error as Error).message}` }, 502);
  }
}

const ACCESS_COOKIE = "mr_access";

function cookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

function fromRunner(request: Request, env: Env): boolean {
  return !!env.RUNNER_TOKEN && request.headers.get("Authorization") === `Bearer ${env.RUNNER_TOKEN}`;
}

/** True for you (the sign-in cookie or no key set, as in local dev) and for the Mac runner. */
function hasAccess(request: Request, env: Env): boolean {
  return !env.ACCESS_KEY || fromRunner(request, env) || cookie(request, ACCESS_COOKIE) === env.ACCESS_KEY;
}

/**
 * The checker is public. Only the email schedules are private. Opening any page
 * once with ?key=<ACCESS_KEY> sets a one-year cookie that unlocks them, then
 * redirects to the same page without the key.
 */
function keyLogin(env: Env, url: URL): Response | null {
  if (!env.ACCESS_KEY || url.searchParams.get("key") !== env.ACCESS_KEY) return null;
  url.searchParams.delete("key");
  return new Response(null, {
    status: 302,
    headers: {
      Location: url.pathname + url.search,
      "Set-Cookie": `${ACCESS_COOKIE}=${env.ACCESS_KEY}; Max-Age=31536000; Path=/; HttpOnly; Secure; SameSite=Lax`,
      "Cache-Control": "no-store",
    },
  });
}

/** The owner code box in the app: the same key as the private link, typed in. */
async function unlock(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST" || !fromApp(request)) return json({ error: "Not allowed." }, 403);
  if (env.LIMITER) {
    const { success } = await env.LIMITER.limit({ key: `unlock:${request.headers.get("CF-Connecting-IP") ?? "unknown"}` });
    if (!success) return json({ error: "Too many tries. Wait a minute." }, 429);
  }
  let code = "";
  try {
    code = String(((await request.json()) as { code?: unknown }).code ?? "").trim();
  } catch {
    return json({ error: "Send JSON." }, 400);
  }
  if (!env.ACCESS_KEY || code !== env.ACCESS_KEY) return json({ error: "That owner code is not right." }, 403);
  const res = json({ ok: true });
  res.headers.set("Set-Cookie", `${ACCESS_COOKIE}=${env.ACCESS_KEY}; Max-Age=31536000; Path=/; HttpOnly; Secure; SameSite=Lax`);
  return res;
}

function noIndex(response: Response): Response {
  const out = new Response(response.body, response);
  out.headers.set("X-Robots-Tag", "noindex, nofollow");
  return out;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const login = keyLogin(env, url);
    if (login) return noIndex(login);
    if (!url.pathname.startsWith("/api/")) return noIndex(await env.ASSETS.fetch(request));

    if (url.pathname === "/api/schedules") return noIndex(await schedules(request, env, url));
    if (url.pathname === "/api/send-report") return noIndex(await sendReport(request, env));
    if (url.pathname === "/api/unlock") return noIndex(await unlock(request, env));

    if (request.method !== "GET") return json({ error: "Use GET." }, 405);
    if (!fromApp(request)) return json({ error: "This API only answers the Localization Checker app." }, 403);

    if (env.LIMITER) {
      const key = request.headers.get("CF-Connecting-IP") ?? "unknown";
      const { success } = await env.LIMITER.limit({ key });
      if (!success) return json({ error: "Too many requests. Wait a minute and try again." }, 429);
    }

    const target = safeTarget(url.searchParams.get("url"));
    if (!target) return json({ error: "Enter a public http or https URL." }, 400);

    if (url.pathname === "/api/page") return getPage(target, url.searchParams.get("lang"));
    if (url.pathname === "/api/status") return getStatus(target);
    return json({ error: "Not found." }, 404);
  },
} satisfies ExportedHandler<Env>;
