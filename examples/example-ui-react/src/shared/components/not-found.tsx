import type { ErrorPageProps } from "@efkit/ui-platform-react";

export function NotFound({ status, context }: ErrorPageProps) {
  return (
    <>
      <title>Page not found</title>
      <section className="error-page">
        <h1>{`${status}: nothing here`}</h1>
        <p>{`No page answers ${new URL(context.url).pathname}.`}</p>
        <a href="/">Back to the home page</a>
      </section>
    </>
  );
}
