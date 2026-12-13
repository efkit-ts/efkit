export type FontFallback =
  | "Arial"
  | "Helvetica"
  | "Verdana"
  | "Georgia"
  | "Times New Roman"
  | "serif"
  | "sans-serif"
  | "monospace"
  | "cursive"
  | "fantasy";

export type FontFormat = "woff" | "woff2" | "truetype" | "opentype" | "embedded-opentype" | "svg";

export interface FontProps {
  /** One font family. Name further families in `fallbackFontFamily`. */
  readonly fontFamily: string;
  /** Tried in order where the web font is unavailable. */
  readonly fallbackFontFamily: FontFallback | readonly FontFallback[];
  /** A web font source. Not every mail client loads web fonts. */
  readonly webFont?: { readonly url: string; readonly format: FontFormat } | undefined;
  readonly fontStyle?: "normal" | "italic" | "oblique" | undefined;
  readonly fontWeight?: string | number | undefined;
}

/** Declares a font family for the whole document. Place it inside `<Head>`. */
export function Font({
  fontFamily,
  fallbackFontFamily,
  webFont,
  fontStyle = "normal",
  fontWeight = 400,
}: FontProps) {
  const fallbacks = [fallbackFontFamily].flat();
  const family = `'${fontFamily.replace(/['<>]/g, "")}'`;
  const source = webFont ? `src:url(${webFont.url}) format('${webFont.format}');` : "";
  const css =
    `@font-face{font-family:${family};font-style:${fontStyle};font-weight:${fontWeight};` +
    `mso-font-alt:'${fallbacks[0]}';${source}}` +
    `*{font-family:${family},${fallbacks.join(",")};}`;
  return <style>{css}</style>;
}
