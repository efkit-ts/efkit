import { hashOf } from "@efkit/ui-platform";
import type { HeldLevel } from "./ui-held-levels.js";

/** What the browser tells the server it holds: which loads may be skipped, and a validator for each thing. */
export function haveOf(held: ReadonlyMap<string, HeldLevel>) {
  return {
    skip: [...held].filter(([, level]) => !level.volatile).map(([key]) => key),
    etags: [...held].map(([key, level]): [string, string] => [
      key,
      hashOf([level.data, level.slots]),
    ]),
  };
}
