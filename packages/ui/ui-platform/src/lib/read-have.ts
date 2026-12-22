import type { Have } from "./have.js";

/** What a browser holds, from its `reuseHeader`; nothing when it is absent or unreadable. */
export function readHave(value: string | null): Have {
  const none = { skip: new Set<string>(), etags: new Map<string, string>() };
  if (!value) {
    return none;
  }
  try {
    const parsed = JSON.parse(decodeURIComponent(value)) as { skip?: unknown; etags?: unknown };
    const skip = Array.isArray(parsed.skip)
      ? parsed.skip.filter((key): key is string => typeof key === "string")
      : [];
    const etags =
      typeof parsed.etags === "object" && parsed.etags !== null
        ? Object.entries(parsed.etags).filter(
            (entry): entry is [string, string] => typeof entry[1] === "string",
          )
        : [];
    return { skip: new Set(skip), etags: new Map(etags) };
  } catch {
    return none;
  }
}
