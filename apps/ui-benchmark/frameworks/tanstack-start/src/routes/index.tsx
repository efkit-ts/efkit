import { createFileRoute, Link } from "@tanstack/react-router";
import { site } from "../../../shared/data";

export const Route = createFileRoute("/")({
  loader: () => ({ visitors: site.visitors }),
  component: HomePage,
});

function HomePage() {
  const { visitors } = Route.useLoaderData();
  return (
    <article className="page home-page">
      <h1>Home</h1>
      <p className="visitors">{`Visitors: ${visitors}`}</p>
      <Link className="users-link" to="/users">
        Users
      </Link>
    </article>
  );
}
