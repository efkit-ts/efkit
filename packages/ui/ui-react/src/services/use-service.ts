import type { Context } from "effect";
import { LevelEnvironment } from "@efkit/ui-platform-react/environment";
import { useContext } from "react";

/** Resolves a service from the page environment synchronously, when the page provides it. */
export function useService<I, S>(token: Context.Key<I, S>): S | undefined {
  const environment = useContext(LevelEnvironment);
  return environment?.resolve(token);
}
