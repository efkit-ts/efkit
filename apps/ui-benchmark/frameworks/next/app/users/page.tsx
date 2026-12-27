import Link from "next/link";
import { filteredUsers } from "../../../shared/data";

export const dynamic = "force-dynamic";

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string }>;
}) {
  const { filter } = await searchParams;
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
      <p className="filter-value">{filter ?? ""}</p>
      <ul className="users-list">
        {users.map((user) => (
          <li key={user.id}>
            <Link className="user-link" href={`/users/${user.id}`}>
              {user.name}
            </Link>
          </li>
        ))}
      </ul>
    </article>
  );
}
