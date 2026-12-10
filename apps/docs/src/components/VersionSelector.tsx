import { Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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

function readOptions(element: HTMLDivElement, fallback: VersionOption[]) {
  const value = element.dataset.options;
  return value ? (JSON.parse(value) as VersionOption[]) : fallback;
}

export default function VersionSelector({ options: initialOptions }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [options, setOptions] = useState(initialOptions);

  useEffect(() => {
    if (root.current) {
      setOptions(readOptions(root.current, initialOptions));
    }
    if (new URL(globalThis.location.href).searchParams.has("page-unavailable")) {
      document.querySelector("#page-unavailable")?.removeAttribute("hidden");
    }
  }, [initialOptions]);

  const current = options.find((option) => option.current) ?? options[0];
  return (
    <div
      ref={root}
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
