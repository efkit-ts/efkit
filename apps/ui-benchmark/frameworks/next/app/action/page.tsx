import { counter } from "../../../shared/data";
import { ActionClient } from "./action-client";

export const dynamic = "force-dynamic";

export default function ActionPage() {
  return (
    <article className="page action-page">
      <h1>Action</h1>
      <ActionClient initial={counter.value} />
    </article>
  );
}
