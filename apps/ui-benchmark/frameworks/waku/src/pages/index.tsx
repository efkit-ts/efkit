import { Link } from "waku";
import { site } from "../../../shared/data";

export default async function HomePage() {
  return (
    <article className="page home-page">
      <h1>Home</h1>
      <p className="visitors">{`Visitors: ${site.visitors}`}</p>
      <Link className="users-link" to="/users">
        Users
      </Link>
    </article>
  );
}

export const getConfig = async () => ({ render: "dynamic" }) as const;
