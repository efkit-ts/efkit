import type { StarlightRouteData } from "@astrojs/starlight/route-data";
import type { ComponentProps, ReactNode } from "react";

type SidebarEntry = StarlightRouteData["sidebar"][number];
type SidebarGroup = Extract<SidebarEntry, { type: "group" }>;

interface Props {
  api?: boolean;
  apiDepth?: number;
  base: string;
  entries: StarlightRouteData["sidebar"];
  nested?: boolean;
  pathname: string;
  version?: string | undefined;
}

function packageHref(group: SidebarGroup, base: string, version?: string) {
  for (const entry of group.entries) {
    if (entry.type === "link") {
      const match = /^(.*\/api\/[^/]+)\//.exec(entry.href);
      if (match) {
        return `${match[1]}/`;
      }
    }
  }
  if (!group.label.startsWith("@efkit/")) {
    throw new Error(`Invalid API entrypoint: ${group.label}`);
  }
  const output = group.label.slice("@efkit/".length).replaceAll("/", "--");
  const scoped = version ? `${version}/` : "";
  return `${base}${scoped}api/${output}/`;
}

type SidebarLink = Extract<SidebarEntry, { type: "link" }>;

/** The attributes React gives a link: its address as text, and the attributes that are set. */
function linkAttrs(link: SidebarLink) {
  const { href, ...attrs } = link.attrs;
  const set = Object.entries({ ...attrs, href: (href ?? link.href)?.toString() }).filter(
    ([, value]) => value !== null && value !== undefined,
  );
  return Object.fromEntries(set) as ComponentProps<"a">;
}

function Badge({ badge }: Readonly<{ badge: NonNullable<SidebarEntry["badge"]> }>) {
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
}: Readonly<Props>) {
  const apiIndex = nested
    ? -1
    : entries.findIndex(
        (entry) => entry.type === "link" && "data-api-reference-index" in entry.attrs,
      );
  let className: string | undefined;
  if (!nested) {
    className = apiIndex === 0 ? "top-level api-nav" : "top-level";
  }
  return (
    <ul className={className}>
      {entries.map((entry, index) => {
        if (!nested && entry.type === "link" && "data-api-reference-index" in entry.attrs) {
          return null;
        }
        const packageGroup = api && apiDepth === 1 && entry.type === "group";
        const href = packageGroup ? packageHref(entry, base, version) : undefined;
        const selected = href !== undefined && pathname.startsWith(href);
        const apiFamily = !nested && apiIndex !== -1 && index > apiIndex;
        let group: ReactNode;
        if (entry.type === "group") {
          group =
            packageGroup && href ? (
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
            );
        }
        return (
          <li key={`${entry.label}-${index}`}>
            {entry.type === "link" ? (
              <a aria-current={entry.isCurrent ? "page" : undefined} {...linkAttrs(entry)}>
                <span>{entry.label}</span>
                {entry.badge && <Badge badge={entry.badge} />}
              </a>
            ) : (
              group
            )}
          </li>
        );
      })}
    </ul>
  );
}
