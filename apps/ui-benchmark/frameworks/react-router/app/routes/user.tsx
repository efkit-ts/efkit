import { Link } from "react-router";
import type { Route } from "./+types/user";
import { findUser } from "../../../shared/data";

export function loader({ params }: Route.LoaderArgs) {
  return { user: findUser(params.id) ?? null };
}

export default function UserPage({ loaderData }: Route.ComponentProps) {
  const { user } = loaderData;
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
