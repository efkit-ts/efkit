/** Whether a request asks for a page: a browser's navigation does, a `fetch` for data does not. */
export const acceptsHtml = (accept: string | null | undefined): boolean =>
  /\btext\/html\b/.test(accept ?? "");
