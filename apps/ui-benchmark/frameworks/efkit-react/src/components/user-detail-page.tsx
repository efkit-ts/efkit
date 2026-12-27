import type { PageProps } from "@efkit/ui-platform-react";
import type { BenchmarkUser } from "../../../shared/data.js";

export function UserDetailPage({ data }: PageProps<BenchmarkUser | null>) {
  return (
    <article className="page user-page">
      <h1 className="user-name">{data ? data.name : "Unknown user"}</h1>
      <p className="user-city">{data ? data.city : "Unknown city"}</p>
      <a className="back-link" href="/users">
        Back
      </a>
    </article>
  );
}
