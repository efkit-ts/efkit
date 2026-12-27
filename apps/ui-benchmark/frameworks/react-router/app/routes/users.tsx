import { Link } from "react-router";
import type { Route } from "./+types/users";
import { filteredUsers } from "../../../shared/data";

export function loader({ request }: Route.LoaderArgs) {
  const filter = new URL(request.url).searchParams.get("filter");
  return { filter: filter ?? "", users: filteredUsers(filter) };
}

export default function UsersPage({ loaderData }: Route.ComponentProps) {
  const { filter, users } = loaderData;
  return (
    <article className="page users-page">
      <h1>Users</h1>
      <form className="filter-form" method="get" action="/users">
        <input className="filter-input" name="filter" />
        <button className="filter-button" type="submit">
          Filter
        </button>
      </form>
      <p className="filter-value">{filter}</p>
      <ul className="users-list">
        {users.map((user) => (
          <li key={user.id}>
            <Link className="user-link" to={`/users/${user.id}`}>
              {user.name}
            </Link>
          </li>
        ))}
      </ul>
    </article>
  );
}
