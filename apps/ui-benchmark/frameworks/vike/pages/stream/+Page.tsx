import { Suspense, use } from "react";
import { useData } from "vike-react/useData";
import type { Data } from "./+data";

function Late({ promise }: { readonly promise: Promise<string> }) {
  return <p className="late">{use(promise)}</p>;
}

export function Page() {
  const { late } = useData<Data>();
  return (
    <article className="page stream-page">
      <h1>Stream</h1>
      <p className="shell">shell</p>
      <Suspense fallback={<p className="pending">pending</p>}>
        <Late promise={late} />
      </Suspense>
    </article>
  );
}
