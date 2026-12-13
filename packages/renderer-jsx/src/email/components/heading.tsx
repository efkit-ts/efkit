import { clsx } from "clsx";

export type HeadingAs = "h1" | "h2" | "h3" | "h4" | "h5" | "h6";

export interface HeadingProps extends JSX.HtmlTag {
  readonly as?: HeadingAs | undefined;
}

export function Heading({ as = "h1", class: className, ...props }: HeadingProps) {
  return <tag of={as} {...props} class={clsx(`efkit-heading efkit-heading-${as[1]}`, className)} />;
}
