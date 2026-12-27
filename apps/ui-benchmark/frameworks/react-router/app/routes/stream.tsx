import { Suspense } from "react";
import { Await } from "react-router";
import type { Route } from "./+types/stream";
import { sleep, streamDelayMs } from "../../../shared/data";

export function loader() {
  return { late: sleep(streamDelayMs).then(() => "ready") };
}

export default function StreamPage({ loaderData }: Route.ComponentProps) {
  return (
    <article className="page stream-page">
      <h1>Stream</h1>
      <p className="shell">shell</p>
      <Suspense fallback={<p className="pending">pending</p>}>
        <Await resolve={loaderData.late}>{(value) => <p className="late">{value}</p>}</Await>
      </Suspense>
    </article>
  );
}
