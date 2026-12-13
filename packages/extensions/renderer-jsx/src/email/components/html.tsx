export type HtmlProps = Readonly<JSX.HtmlHtmlTag>;

export function Html({ lang = "en", dir = "ltr", ...props }: HtmlProps) {
  return <html {...props} lang={lang} dir={dir} />;
}
