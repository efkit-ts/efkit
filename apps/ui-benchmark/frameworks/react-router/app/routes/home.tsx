import { Link } from "react-router";
import { site } from "../../../shared/data";

export default function HomePage() {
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
