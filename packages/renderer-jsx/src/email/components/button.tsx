import { clsx } from "clsx";

export type ButtonProps = Readonly<JSX.HtmlAnchorTag>;

export function Button({ class: className, target = "_blank", ...props }: ButtonProps) {
  return <a {...props} class={clsx("efkit-button", className)} target={target} />;
}
