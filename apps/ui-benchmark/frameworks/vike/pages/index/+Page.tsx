import { useData } from "vike-react/useData";
import type { Data } from "./+data";

export function Page() {
  const { visitors } = useData<Data>();
  return (
    <article className="page home-page">
      <h1>Home</h1>
      <p className="visitors">{`Visitors: ${visitors}`}</p>
      <a className="users-link" href="/users">
        Users
      </a>
    </article>
  );
}
