// src/components/SiteNav.tsx
// Links to the three Morning Readout tools. The current tool is marked, and
// its bar stays showing. On hover, a thick bar in the site's accent color
// draws in under a link, and draws back out when the pointer leaves.

const TOOLS = [
  { id: "locale", name: "Localization Checker", href: "https://locale.morningreadout.com/" },
  { id: "speed", name: "Performance Monitor", href: "https://speed.morningreadout.com/" },
  { id: "jobs", name: "Job Finder", href: "https://jobs.morningreadout.com/" },
] as const;

export default function SiteNav({ current }: { current: (typeof TOOLS)[number]["id"] }) {
  return (
    <nav className="site-nav" aria-label="Morning Readout tools">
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
