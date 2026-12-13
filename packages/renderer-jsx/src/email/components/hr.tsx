import { clsx } from "clsx";

export type HrProps = Readonly<JSX.HtmlTag>;

export function Hr({ class: className, ...props }: HrProps) {
  return <hr {...props} class={clsx("efkit-hr", className)} />;
}
