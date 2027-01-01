/** The document's opening `<html>` tag, with its language when the platform declares one. */
export function uiHtmlOpen(lang: string | undefined): string {
  return lang
    ? `<html lang="${lang.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}">`
    : "<html>";
}
