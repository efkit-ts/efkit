import {
  NavigationMenu,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
} from "./ui/navigation-menu";

interface Props {
  base: string;
  className?: string;
  section: "api" | "documentation" | "extensions" | "ui";
}

export default function SectionNavigation({ base, className, section }: Props) {
  return (
    <NavigationMenu className={className} aria-label="Site sections">
      <NavigationMenuList className="gap-4 space-x-0 justify-start ps-0">
        <NavigationMenuItem>
          <NavigationMenuLink
            className="whitespace-nowrap text-[var(--sl-color-gray-2)] no-underline hover:text-[var(--sl-color-white)] data-[active]:font-bold data-[active]:text-[var(--sl-color-text-accent)]"
            href={base}
            aria-current={section === "documentation" ? "true" : undefined}
            data-active={section === "documentation" ? "" : undefined}
          >
            Documentation
          </NavigationMenuLink>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuLink
            className="whitespace-nowrap text-[var(--sl-color-gray-2)] no-underline hover:text-[var(--sl-color-white)] data-[active]:font-bold data-[active]:text-[var(--sl-color-text-accent)]"
            href={`${base}extensions/`}
            aria-current={section === "extensions" ? "true" : undefined}
            data-active={section === "extensions" ? "" : undefined}
          >
            Extensions
          </NavigationMenuLink>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuLink
            className="whitespace-nowrap text-[var(--sl-color-gray-2)] no-underline hover:text-[var(--sl-color-white)] data-[active]:font-bold data-[active]:text-[var(--sl-color-text-accent)]"
            href={`${base}ui/`}
            aria-current={section === "ui" ? "true" : undefined}
            data-active={section === "ui" ? "" : undefined}
          >
            UI
          </NavigationMenuLink>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuLink
            className="whitespace-nowrap text-[var(--sl-color-gray-2)] no-underline hover:text-[var(--sl-color-white)] data-[active]:font-bold data-[active]:text-[var(--sl-color-text-accent)]"
            href={`${base}reference/packages/`}
            aria-current={section === "api" ? "true" : undefined}
            data-active={section === "api" ? "" : undefined}
          >
            API References
          </NavigationMenuLink>
        </NavigationMenuItem>
      </NavigationMenuList>
    </NavigationMenu>
  );
}
