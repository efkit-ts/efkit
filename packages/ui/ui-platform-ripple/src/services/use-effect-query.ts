import type { UiWork } from "@efkit/ui-platform";
import type { AsyncResult } from "ripple";
import { RippleUiEnvironment } from "./ripple-environment.js";

/**
 * The query of the page's environment, for `trackAsync` inside an `@try` block: the block shows
 * its `@pending` branch until the work settles and its `@catch` branch when it fails. Ripple
 * stamps each `trackAsync` call it compiles, so the component makes that call:
 * `trackAsync(useEffectQuery(function* () { ... }))`. Unmounting aborts the work.
 */
export function useEffectQuery<A>(
  work: () => UiWork<A>,
): (previous: A | undefined) => AsyncResult<A> {
  const environment = RippleUiEnvironment.get();
  return () => {
    const abortController = new AbortController();
    return { promise: environment.run(work, abortController.signal), abortController };
  };
}
