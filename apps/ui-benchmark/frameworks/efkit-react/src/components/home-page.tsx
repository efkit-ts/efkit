import type { PageProps } from "@efkit/ui-platform-react";

export function HomePage({ data }: PageProps<number>) {
  return (
    <article className="page home-page">
      <h1>Home</h1>
      <p className="visitors">{`Visitors: ${data}`}</p>
      <a className="users-link" href="/users">
        Users
      </a>
    </article>
  );
}
