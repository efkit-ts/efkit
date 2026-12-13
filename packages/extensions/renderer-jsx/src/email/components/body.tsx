import { clsx } from "clsx";

export type BodyProps = Readonly<JSX.HtmlBodyTag>;

export function Body({ lang = "en", dir = "ltr", ...props }: BodyProps) {
  return <body {...props} class={clsx("efkit-body", props.class)} lang={lang} dir={dir} />;
}
