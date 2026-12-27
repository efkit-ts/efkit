import { Await, createFileRoute, defer } from "@tanstack/react-router";
import { Suspense } from "react";
import { sleep, streamDelayMs } from "../../../shared/data";

export const Route = createFileRoute("/stream")({
  loader: () => ({ late: defer(sleep(streamDelayMs).then(() => "ready")) }),
  component: StreamPage,
});

function StreamPage() {
  const { late } = Route.useLoaderData();
  return (
    <article className="page stream-page">
      <h1>Stream</h1>
      <p className="shell">shell</p>
      <Suspense fallback={<p className="pending">pending</p>}>
        <Await promise={late}>{(value) => <p className="late">{value}</p>}</Await>
      </Suspense>
    </article>
  );
}
