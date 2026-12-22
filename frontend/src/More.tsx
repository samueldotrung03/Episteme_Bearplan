const MORE_LINKS = [
  { href: "#inbox", label: "Inbox", icon: "icon-inbox" },
  { href: "#study", label: "Study", icon: "icon-study" },
  { href: "#stats", label: "Stats", icon: "icon-stats" },
  { href: "#assistant", label: "Assistant", icon: "icon-assistant" },
  { href: "#settings", label: "Settings", icon: "icon-gear" },
] as const;

/** The phone bar's fifth tab: a page that lists the sections that do not fit in the bar. */
export function More({ visible, onNavigate }: { visible: boolean; onNavigate: (event: React.MouseEvent<HTMLAnchorElement>, hash: string) => void }) {
  return <section hidden={!visible} className="more-screen" aria-labelledby="more-heading">
    <div className="screen-head"><h2 id="more-heading">More</h2></div>
    <ul className="more-list">
      {MORE_LINKS.map(({ href, label, icon }) => <li key={href}>
        <a className="more-link" href={href} onClick={(event) => onNavigate(event, href)}>
          <span className={`icon ${icon}`} aria-hidden="true" />
          <span className="more-label">{label}</span>
          <span className="icon icon-more-chevron" aria-hidden="true" />
        </a>
      </li>)}
    </ul>
  </section>;
}
