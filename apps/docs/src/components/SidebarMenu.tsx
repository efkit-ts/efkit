import type { StarlightRouteData } from "@astrojs/starlight/route-data";

type SidebarEntry = StarlightRouteData["sidebar"][number];
type SidebarGroup = Extract<SidebarEntry, { type: "group" }>;

interface Props {
  api?: boolean;
  apiDepth?: number;
  base: string;
  entries: StarlightRouteData["sidebar"];
  nested?: boolean;
  pathname: string;
  version?: string;
}

function packageHref(group: SidebarGroup, base: string, version?: string) {
  for (const entry of group.entries) {
    if (entry.type === "link") {
      const match = entry.href.match(/^(.*\/api\/[^/]+)\//);
      if (match) {
        return `${match[1]}/`;
      }
    }
  }
  if (!group.label.startsWith("@efkit/")) {
    throw new Error(`Invalid API entrypoint: ${group.label}`);
  }
  const output = group.label.slice("@efkit/".length).replaceAll("/", "--");
  return `${base}${version ? `${version}/` : ""}api/${output}/`;
}

function Badge({ badge }: { badge: NonNullable<SidebarEntry["badge"]> }) {
  return (
    <span className={badge.class} data-variant={badge.variant}>
      {badge.text}
    </span>
  );
}

export default function SidebarMenu({
  api = false,
  apiDepth = 0,
  base,
  entries,
  nested = false,
  pathname,
  version,
}: Props) {
  const apiIndex = nested
    ? -1
    : entries.findIndex(
        (entry) => entry.type === "link" && "data-api-reference-index" in entry.attrs,
      );
  return (
    <ul className={!nested ? (apiIndex === 0 ? "top-level api-nav" : "top-level") : undefined}>
      {entries.map((entry, index) => {
        if (!nested && entry.type === "link" && "data-api-reference-index" in entry.attrs) {
          return null;
        }
        const packageGroup = api && apiDepth === 1 && entry.type === "group";
        const href = packageGroup ? packageHref(entry, base, version) : undefined;
        const selected = href !== undefined && pathname.startsWith(href);
        const apiFamily = !nested && apiIndex !== -1 && index > apiIndex;
        return (
          <li key={`${entry.label}-${index}`}>
            {entry.type === "link" ? (
              <a
                href={entry.href}
                aria-current={entry.isCurrent ? "page" : undefined}
                {...entry.attrs}
              >
                <span>{entry.label}</span>
                {entry.badge && <Badge badge={entry.badge} />}
              </a>
            ) : packageGroup && href ? (
              <>
                <a
                  href={href}
                  data-api-package
                  aria-current={pathname === href ? "page" : undefined}
                >
                  <span>{entry.label}</span>
                  {entry.badge && <Badge badge={entry.badge} />}
                </a>
                {selected && (
                  <SidebarMenu
                    api
                    apiDepth={apiDepth + 1}
                    base={base}
                    entries={entry.entries}
                    nested
                    pathname={pathname}
                    version={version}
                  />
                )}
              </>
            ) : (
              <>
                <div className="group-label">
                  <span>{entry.label}</span>
                  {entry.badge && <Badge badge={entry.badge} />}
                </div>
                <SidebarMenu
                  api={api || apiFamily}
                  apiDepth={apiFamily ? 1 : apiDepth + 1}
                  base={base}
                  entries={entry.entries}
                  nested
                  pathname={pathname}
                  version={version}
                />
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
