import type { PageProps } from "@efkit/ui-platform-react";
import { useDispatcher } from "@efkit/ui-platform-react";
import { Suspense, use, useState } from "react";
import { Late } from "../actions.js";

function LateContent({ result }: { readonly result: Promise<string> }) {
  return <p className="late">{use(result)}</p>;
}

function LateReader() {
  const late = useDispatcher(Late);
  const [result] = useState(() => late(new Late({})));
  return (
    <Suspense fallback={<p className="pending">pending</p>}>
      <LateContent result={result} />
    </Suspense>
  );
}

export function StreamPage(_props: PageProps) {
  return (
    <article className="page stream-page">
      <h1>Stream</h1>
      <p className="shell">shell</p>
      <LateReader />
    </article>
  );
}
