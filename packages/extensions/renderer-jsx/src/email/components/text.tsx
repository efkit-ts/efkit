import { clsx } from "clsx";

export type TextProps = Readonly<JSX.HtmlTag>;

export function Text({ class: className, ...props }: TextProps) {
  return <p {...props} class={clsx("efkit-text", className)} />;
}
