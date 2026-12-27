import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/error")({
  loader: (): never => {
    throw new Error("benchmark failure");
  },
  component: () => null,
});
