import { useDispatcher } from "@efkit/ui-platform-react/hydration";
import { useEffect, useState } from "react";
import { Ticks } from "./ticks.action";

/** The first server function of this file is the call of `useDispatcher`, which the plugin compiles. */
export function Following() {
  const ticks = useDispatcher(Ticks);
  const [value, setValue] = useState("pending");
  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      for await (const next of await ticks(new Ticks({}), { signal: abort.signal })) {
        setValue(`value ${next}`);
      }
    })().catch(() => undefined);
    return () => abort.abort();
  }, []);
  return <p className="live">{value}</p>;
}
