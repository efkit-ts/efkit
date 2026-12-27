import { useData } from "vike-react/useData";
import type { Data } from "./+data";

export function Page() {
  const { user } = useData<Data>();
  return (
    <article className="page user-page">
      <h1 className="user-name">{user ? user.name : "Unknown user"}</h1>
      <p className="user-city">{user ? user.city : "Unknown city"}</p>
      <a className="back-link" href="/users">
        Back
      </a>
    </article>
  );
}
