import { clsx } from "clsx";

export type ImgProps = Readonly<JSX.HtmlImageTag>;

export function Img({ class: className, alt = "", ...props }: ImgProps) {
  return <img {...props} class={clsx("efkit-img", className)} alt={alt} />;
}
