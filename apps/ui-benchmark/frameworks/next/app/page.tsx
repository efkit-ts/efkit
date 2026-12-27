import Link from "next/link";
import { site } from "../../shared/data";

export const dynamic = "force-dynamic";

export default function HomePage() {
  return (
    <article className="page home-page">
      <h1>Home</h1>
      <p className="visitors">{`Visitors: ${site.visitors}`}</p>
      <Link className="users-link" href="/users">
        Users
      </Link>
    </article>
  );
}
