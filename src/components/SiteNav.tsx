// src/components/SiteNav.tsx
// Links to the Morning Readout homepage and the three tools. The current tool
// is marked, and its bar stays showing. On hover, a thick bar in the site's accent color
// draws in under a link, and draws back out when the pointer leaves.

const TOOLS = [
  { id: "home", name: "Morning Readout", href: "https://morningreadout.com/" },
  { id: "locale", name: "Localization Checker", href: "https://locale.morningreadout.com/" },
  { id: "speed", name: "Performance Monitor", href: "https://speed.morningreadout.com/" },
  { id: "jobs", name: "Job Finder", href: "https://jobs.morningreadout.com/" },
] as const;

export default function SiteNav({ current }: { current: Exclude<(typeof TOOLS)[number]["id"], "home"> }) {
  return (
    <nav className="site-nav" aria-label="Morning Readout">
      <ul className="site-nav__list">
        {TOOLS.map((t) => (
          <li key={t.id}>
            <a className="site-nav__link" href={t.href} aria-current={t.id === current ? "page" : undefined}>
              {t.name}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
