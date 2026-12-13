import type { MessagingRecord } from "../src/index.js";

/** The CloudEvents prefix of an application that names itself nothing: `com.efkit`. */
const prefix = "com.efkit";

/**
 * One structured-mode CloudEvents record, as a publishing application sends
 * it: `type` is `<prefix>.messaging.<event>` and `data` is the payload.
 */
export function eventRecord(
  event: string,
  data: unknown = {},
  options: { readonly id?: string; readonly source?: string; readonly type?: string } = {},
): MessagingRecord {
  return {
    destination: "topic",
    value: new TextEncoder().encode(
      JSON.stringify({
        specversion: "1.0",
        id: options.id ?? "inv-1",
        source: options.source ?? "com.efkit.orders",
        type: options.type ?? `${prefix}.messaging.${event}`,
        time: "2026-12-09T08:42:00.000Z",
        data,
      }),
    ),
  };
}
