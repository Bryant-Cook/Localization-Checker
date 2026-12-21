# Localization Checker

[![Checks](https://github.com/Bryant-Cook/Localization-Checker/actions/workflows/checks.yml/badge.svg)](https://github.com/Bryant-Cook/Localization-Checker/actions/workflows/checks.yml)

![Localization Checker comparing the German, Spanish, and French versions of a Dropbox page, with the report summary](docs/screenshot.png)

Compare every language version of a page with the original. Enter a page in its main language. The checker finds its other versions through hreflang links, or you add pages by hand. Then it checks each version and gives you a report that you can download as CSV or copy as Markdown into a ticket.

## What it checks

| Check | What it finds |
| --- | --- |
| Page loads and redirects | Versions that return an error, or that redirect to another country's page |
| Page language | `<html lang>` that is missing or does not match the hreflang value |
| hreflang | Versions that do not link back to the source, do not list themselves, or list a different set of versions. Also a missing x-default |
| Canonical link | A canonical that points to another language version, which tells search engines to ignore the page |
| Untranslated text | Text, titles, descriptions, and image alt text that are the same as on the source page |
| Wrong language | Text blocks that read as another language, found by counting common words such as "the", "und", and "les" |
| Currency and number format | Prices in the wrong currency for the region, and the wrong decimal separator |
| Links to another locale | Links on a French page, for example, that send shoppers to the US site |
| Broken links (optional) | Up to 25 links on each page that return an error |
| Missing alt text | Images without an alt attribute |

Words that never change, such as brand names, go in the "Words that are never translated" field, so text made only of those words is not reported.

## How it works

The app is a Next.js static export served by one Cloudflare Worker (`worker/index.ts`). Browsers cannot read other sites' HTML, so the Worker fetches each page and returns its HTML. All checks run in the browser (`src/lib/`), and nothing is stored.

The Worker only answers requests from the app. It only fetches public http and https URLs, and it limits each visitor to 150 requests a minute.

When a check runs, the address bar gets its settings (`src/lib/share.ts`): `url`, `langs`, `keep`, `links`, `lighthouse`, and `add`. A bookmark of that address, or the button in a report email, opens the checker and runs the same check again. With no `langs`, it checks every language the page lists.

Some sites block automated requests with a bot challenge. For those pages, the app asks you to paste the page's HTML (View Page Source) and checks that instead.

## Commands

| Command | What it does |
| --- | --- |
| `npm run preview` | Builds the app and runs it with the Worker at http://localhost:8787 |
| `npm run dev` | Runs the Next.js dev server (the API is not available there) |
| `npm test` | Runs the check tests |
| `npm run typecheck` | Type-checks the app and the Worker |
| `npm run deploy` | Builds and deploys to Cloudflare |

To test against a real site, run `npm run preview`, then:

```bash
LIVE=http://127.0.0.1:8787 LIVE_URL=https://www.example.com/ npx vitest run tests/live.test.ts --silent=false
```

## Project rules

- Dark mode uses the `.dark-theme` class on `<body>`. Colors live in `src/styles/partials/_variables.scss`.
- No inline `style` attributes. Add classes to the SCSS partials instead.
- Severity is always shown as text, never by color alone.
