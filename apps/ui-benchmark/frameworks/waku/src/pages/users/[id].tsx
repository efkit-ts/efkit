import { Link } from "waku";
import { findUser } from "../../../../shared/data";

export default async function UserPage({ params }: { readonly params: { id: string } }) {
  const user = findUser(params.id);
  return (
    <article className="page user-page">
      <h1 className="user-name">{user ? user.name : "Unknown user"}</h1>
      <p className="user-city">{user ? user.city : "Unknown city"}</p>
      <Link className="back-link" to="/users">
        Back
      </Link>
    </article>
  );
}

export const getConfig = async () => ({ render: "dynamic" }) as const;
