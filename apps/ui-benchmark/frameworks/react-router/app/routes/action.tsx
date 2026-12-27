import { Form } from "react-router";
import type { Route } from "./+types/action";
import { counter } from "../../../shared/data";

export function loader() {
  return { count: counter.value };
}

export function action() {
  counter.value += 1;
  return { count: counter.value };
}

export default function ActionPage({ loaderData }: Route.ComponentProps) {
  const { count } = loaderData;
  return (
    <article className="page action-page">
      <h1>Action</h1>
      <p className="count" data-count={count}>
        {count}
      </p>
      <Form method="post">
        <button className="increment" type="submit">
          Increment
        </button>
      </Form>
    </article>
  );
}
