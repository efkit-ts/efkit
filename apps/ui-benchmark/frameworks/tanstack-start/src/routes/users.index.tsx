import { createFileRoute, Link } from "@tanstack/react-router";
import { filteredUsers } from "../../../shared/data";

export const Route = createFileRoute("/users/")({
  validateSearch: (search: Record<string, unknown>) => ({
    filter: typeof search.filter === "string" ? search.filter : undefined,
  }),
  loaderDeps: ({ search }) => ({ filter: search.filter }),
  loader: ({ deps }) => ({ filter: deps.filter ?? "", users: filteredUsers(deps.filter) }),
  component: UsersPage,
});

function UsersPage() {
  const { filter, users } = Route.useLoaderData();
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
            <Link className="user-link" to="/users/$id" params={{ id: user.id }}>
              {user.name}
            </Link>
          </li>
        ))}
      </ul>
    </article>
  );
}
