import { useData } from "vike-react/useData";
import type { Data } from "./+data";

export function Page() {
  const { filter, users } = useData<Data>();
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
            <a className="user-link" href={`/users/${user.id}`}>
              {user.name}
            </a>
          </li>
        ))}
      </ul>
    </article>
  );
}
