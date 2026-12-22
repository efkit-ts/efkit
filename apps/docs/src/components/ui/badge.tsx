import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type BadgeProps =
  | (ComponentProps<"span"> & { href?: never })
  | (ComponentProps<"a"> & { href: string });

export function Badge({ className, ...props }: BadgeProps) {
  const classes = cn(
    "inline-flex shrink-0 items-center justify-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs font-medium whitespace-nowrap text-foreground transition-colors [a&]:no-underline",
    className,
  );
  return props.href === undefined ? (
    <span data-slot="badge" className={classes} {...props} />
  ) : (
    <a data-slot="badge" className={classes} {...props} />
  );
}
