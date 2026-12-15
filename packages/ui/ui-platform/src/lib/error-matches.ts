import type { UiErrorMatch } from "../types/ui.js";
import { failureStatus } from "./failure-status.js";

/** Whether the failure is one the match answers. */
export function errorMatches(match: UiErrorMatch, failure: unknown): boolean {
  switch (match.kind) {
    case "any":
      return true;
    case "type":
      return failure instanceof match.type;
    case "status":
      return failureStatus(failure) === match.status;
    case "range": {
      const status = failureStatus(failure);
      return status !== undefined && status >= match.first && status < match.first + 100;
    }
  }
}
