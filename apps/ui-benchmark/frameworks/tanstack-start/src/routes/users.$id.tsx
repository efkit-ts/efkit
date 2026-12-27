import { createFileRoute, Link } from "@tanstack/react-router";
import { findUser } from "../../../shared/data";

export const Route = createFileRoute("/users/$id")({
  loader: ({ params }) => ({ user: findUser(params.id) ?? null }),
  component: UserPage,
});

function UserPage() {
  const { user } = Route.useLoaderData();
  return (
    <article className="page user-page">
      <h1 className="user-name">{user ? user.name : "Unknown user"}</h1>
      <p className="user-city">{user ? user.city : "Unknown city"}</p>
      <Link className="back-link" to="/users">
        Back
      </Link>
    </article>
  );
}
