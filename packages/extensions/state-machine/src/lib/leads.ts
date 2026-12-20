import { Equal } from "effect";

/**
 * Whether declared `(from, to)` pairs lead from one state to another, through
 * any number of steps: a copy that went through several transitions shows the
 * state it started from and the one it holds now.
 */
export function leads(
  pairs: readonly (readonly [from: unknown, to: unknown])[],
  from: unknown,
  to: unknown,
): boolean {
  if (Equal.equals(from, to)) {
    return true;
  }
  const seen: unknown[] = [from];
  for (const reached of seen) {
    for (const [start, end] of pairs) {
      if (Equal.equals(start, reached) && !seen.some((state) => Equal.equals(state, end))) {
        if (Equal.equals(end, to)) {
          return true;
        }
        seen.push(end);
      }
    }
  }
  return false;
}
