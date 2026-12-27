import { counter } from "../../../shared/data";
import { ActionClient } from "../components/action-client";

export default async function ActionPage() {
  const increment = async () => {
    "use server";
    counter.value += 1;
    return counter.value;
  };
  return (
    <article className="page action-page">
      <h1>Action</h1>
      <ActionClient initial={counter.value} increment={increment} />
    </article>
  );
}

export const getConfig = async () => ({ render: "dynamic" }) as const;
