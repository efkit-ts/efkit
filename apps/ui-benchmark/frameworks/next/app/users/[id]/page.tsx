import Link from "next/link";
import { findUser } from "../../../../shared/data";

export const dynamic = "force-dynamic";

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = findUser(id);
  return (
    <article className="page user-page">
      <h1 className="user-name">{user ? user.name : "Unknown user"}</h1>
      <p className="user-city">{user ? user.city : "Unknown city"}</p>
      <Link className="back-link" href="/users">
        Back
      </Link>
    </article>
  );
}
