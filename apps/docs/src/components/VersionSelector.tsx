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
      label: item.slug,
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

// A version reads `v<major>`. A development build has no major and keeps its label.
function majorOf(option: VersionOption) {
  return /^v?(\d+)/.exec(option.version)?.[1] ?? /^v(\d+)/.exec(option.label)?.[1];
}

// The exact version stays available as a tooltip.
function titleOf(option: VersionOption) {
  return option.label === option.version ? option.label : `${option.label} ${option.version}`;
}

function label(option: VersionOption) {
  const major = majorOf(option);
  return (
    <>
      <span className="docs-version-major">{major ? `v${major}` : option.label}</span>
      {major && <span className="docs-version-channel">{option.channel}</span>}
    </>
  );
}

// Newest major first. An alpha line of a major comes before that major's stable releases.
function newestFirst(options: VersionOption[]) {
  const rank = (option: VersionOption) => {
    const major = Number(majorOf(option));
    return Number.isNaN(major) ? Number.POSITIVE_INFINITY : major;
  };
  return [...options].sort(
    (a, b) => rank(b) - rank(a) || Number(b.channel === "alpha") - Number(a.channel === "alpha"),
  );
}

// An alpha is listed beside the latest stable release only when it is a later version.
// With equal numbers the alpha is the earlier release, so comparing the numbers is enough.
function isLater(alpha: VersionOption, stable: VersionOption) {
  const numbers = (option: VersionOption) => option.version.split("-")[0].split(".").map(Number);
  const [a, b] = [numbers(alpha), numbers(stable)];
  const index = a.findIndex((part, position) => part !== b[position]);
  return index !== -1 && a[index] > b[index];
}

function assembledOptions(options: VersionOption[]) {
  const stable = options.find((option) => option.channel === "latest");
  const alpha = newestFirst(options.filter((option) => option.channel === "alpha"))[0];
  if (!stable) {
    return alpha ? [alpha] : [];
  }
  return alpha && isLater(alpha, stable) ? [alpha, stable] : [stable];
}

export default function VersionSelector({ options: initialOptions }: Props) {
  const [options, setOptions] = useState(initialOptions);
  const [assembled, setAssembled] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${siteRoot()}versions.json`, { signal: controller.signal })
      .then((response) => (response.ok ? (response.json() as Promise<Manifest>) : undefined))
      .then((manifest) => {
        const fromSite = manifest && fromManifest(manifest, siteRoot());
        if (fromSite) {
          setOptions(fromSite);
          setAssembled(true);
        }
      })
      .catch(() => undefined);
    if (new URL(globalThis.location.href).searchParams.has("page-unavailable")) {
      showUnavailableNotice();
    }
    return () => controller.abort();
  }, []);

  const current = options.find((option) => option.current) ?? options[0];
  const listed = assembled ? assembledOptions(options) : newestFirst(options);
  return (
    <div
      className="docs-version"
      data-efkit-version-selector
      data-options={JSON.stringify(initialOptions)}
      data-pagefind-ignore
    >
      {!assembled && options.length < 2 && (!current || !majorOf(current)) ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger
            className="docs-version-trigger"
            aria-label="Documentation version"
            title={titleOf(current)}
          >
            {label(current)}
            <ChevronDown aria-hidden className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="docs-version-menu border-[var(--sl-color-gray-5)] bg-[var(--sl-color-bg-nav)] text-[var(--sl-color-text)]"
            align="end"
            aria-label="Documentation versions"
          >
            {listed.map((option) => (
              <DropdownMenuItem
                className="focus:bg-[var(--sl-color-gray-6)] focus:text-[var(--sl-color-text)]"
                key={option.href}
                asChild
              >
                <a
                  className="docs-version-option"
                  href={option.href}
                  title={titleOf(option)}
                  aria-current={option.current ? "page" : undefined}
                >
                  {label(option)}
                  <span className="docs-version-availability">
                    {option.available ? "" : "Unavailable"}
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
