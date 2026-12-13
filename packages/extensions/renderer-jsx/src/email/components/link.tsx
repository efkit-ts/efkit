import { clsx } from "clsx";

export type LinkProps = Readonly<JSX.HtmlAnchorTag>;

export function Link({ class: className, target = "_blank", ...props }: LinkProps) {
  return <a {...props} class={clsx("efkit-link", className)} target={target} />;
}
