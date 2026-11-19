export function traceTimingEnabled(): boolean {
  const runtime: typeof globalThis & {
    readonly process?: { readonly env?: Readonly<Record<string, string | undefined>> };
  } = globalThis;
  const value = runtime.process?.env?.EFFEX_TRACE_TIMING;
  if (value === undefined || value === "" || value === "0" || value === "false") {
    return false;
  }
  if (value === "1" || value === "true") {
    return true;
  }
  throw new TypeError("EFFEX_TRACE_TIMING must be 1, true, 0 or false");
}
