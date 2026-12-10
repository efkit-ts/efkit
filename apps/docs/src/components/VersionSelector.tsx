import { Check, ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

export interface VersionOption {
  available: boolean;
  channel: "alpha" | "latest" | "stable";
  current: boolean;
  href: string;
  label: string;
  version: string;
}

interface Props {
  options: VersionOption[];
}

interface Manifest {
  schema: number;
  versions: { slug: string; version: string; channel: VersionOption["channel"]; pages: string[] }[];
}

const unavailableMessage =
  "The page is not available in this version. You are viewing its index instead.";

// The assembled site publishes versions.json above every snapshot's base path.
function siteRoot() {
  return new URL("../", new URL(import.meta.env.BASE_URL, globalThis.location.origin)).pathname;
}

function fromManifest(manifest: Manifest, root: string): VersionOption[] | undefined {
  if (manifest.schema !== 1 || !Array.isArray(manifest.versions)) {
    return undefined;
  }
  const rest = decodeURIComponent(globalThis.location.pathname).slice(root.length);
  const [slug = ""] = rest.split("/");
  const route = rest.slice(slug.length + 1);
  if (!manifest.versions.some((item) => item.slug === slug)) {
    return undefined;
  }
  return manifest.versions.map((item) => {
    const available = route === "" || item.pages.includes(route);
    const page = available ? route.split("/").map(encodeURIComponent).join("/") : "";
    return {
      available,
      channel: item.channel,
      current: item.slug === slug,
      href: `${root}${item.slug}/${page}${available ? "" : "?page-unavailable=1"}`,
      label: item.version,
      version: item.version,
    };
  });
}

function showUnavailableNotice() {
  const existing = document.querySelector("#page-unavailable");
  if (existing) {
    existing.removeAttribute("hidden");
    return;
  }
  const notice = document.createElement("p");
  notice.id = "page-unavailable";
  notice.setAttribute("role", "status");
  notice.textContent = unavailableMessage;
  document.querySelector("main")?.prepend(notice);
}

export default function VersionSelector({ options: initialOptions }: Props) {
  const [options, setOptions] = useState(initialOptions);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${siteRoot()}versions.json`, { signal: controller.signal })
      .then((response) => (response.ok ? (response.json() as Promise<Manifest>) : undefined))
      .then((manifest) => {
        const fromSite = manifest && fromManifest(manifest, siteRoot());
        if (fromSite) {
          setOptions(fromSite);
        }
      })
      .catch(() => undefined);
    if (new URL(globalThis.location.href).searchParams.has("page-unavailable")) {
      showUnavailableNotice();
    }
    return () => controller.abort();
  }, []);

  const current = options.find((option) => option.current) ?? options[0];
  return (
    <div
      className="docs-version"
      data-efkit-version-selector
      data-options={JSON.stringify(initialOptions)}
      data-pagefind-ignore
    >
      {options.length < 2 ? (
        <span>{current?.label ?? "Development"}</span>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger className="docs-version-trigger" aria-label="Documentation version">
            <span className="truncate">{current.label}</span>
            <small>{current.channel}</small>
            <ChevronDown aria-hidden className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="border-[var(--sl-color-gray-5)] bg-[var(--sl-color-bg-nav)] text-[var(--sl-color-text)]"
            align="end"
            aria-label="Documentation versions"
          >
            {options.map((option) => (
              <DropdownMenuItem
                className="focus:bg-[var(--sl-color-gray-6)] focus:text-[var(--sl-color-text)]"
                key={option.href}
                asChild
              >
                <a className="docs-version-option" href={option.href}>
                  <span>
                    <strong>{option.version}</strong>
                    <small>{option.channel}</small>
                  </span>
                  <span className="docs-version-availability">
                    {option.available ? "Available" : "Unavailable"}
                  </span>
                  {option.current && <Check aria-hidden className="size-3.5" />}
                </a>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
