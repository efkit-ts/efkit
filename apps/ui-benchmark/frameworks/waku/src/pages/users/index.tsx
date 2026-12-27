import { Link } from "waku";
import { filteredUsers } from "../../../../shared/data";

export default async function UsersPage({ query }: { readonly query?: string }) {
  const filter = new URLSearchParams((query ?? "").replace(/^\?/, "")).get("filter") ?? "";
  const users = filteredUsers(filter);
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

export const getConfig = async () => ({ render: "dynamic" }) as const;
