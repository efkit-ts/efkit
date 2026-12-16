import type { ErrorMatch } from "../types/ui.js";

/** The more specific the match, the lower: a status, then an error class, then a range, then any. */
export const errorRank = (match: ErrorMatch): number =>
  ({ status: 0, type: 1, range: 2, any: 3 })[match.kind];
