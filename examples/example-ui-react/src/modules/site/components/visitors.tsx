import type { SlotProps } from "@efkit/ui-platform-react";
import { useDispatcher } from "@efkit/ui-platform-react/hydration";
import { useEffect, useState } from "react";
import { Visits } from "../actions/visits.actions";

/**
 * The server renders the count the slot's handler returned; the browser then follows every visit,
 * in any open page. The stream ends when the component unmounts, which aborts the call.
 */
export function Visitors({ data }: SlotProps<number>) {
  const visits = useDispatcher(Visits);
  const [count, setCount] = useState(data);
  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      for await (const next of await visits(new Visits({}), { signal: abort.signal })) {
        setCount(next);
      }
    })().catch(() => undefined);
    return () => abort.abort();
  }, []);
  return <p>{`Visit #${count} since the server started, followed live by every open page.`}</p>;
}
