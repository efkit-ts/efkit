import { Suspense } from "react";
import { sleep, streamDelayMs } from "../../../shared/data";

async function Late() {
  await sleep(streamDelayMs);
  return <p className="late">ready</p>;
}

export default async function StreamPage() {
  return (
    <article className="page stream-page">
      <h1>Stream</h1>
      <p className="shell">shell</p>
      <Suspense fallback={<p className="pending">pending</p>}>
        <Late />
      </Suspense>
    </article>
  );
}

export const getConfig = async () => ({ render: "dynamic" }) as const;
