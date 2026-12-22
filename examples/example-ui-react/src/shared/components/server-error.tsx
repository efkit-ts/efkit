import type { ErrorPageProps } from "@efkit/ui-platform-react";

export function ServerError({ status }: ErrorPageProps) {
  return (
    <>
      <title>Something went wrong</title>
      <section className="error-page">
        <h1>{`${status}: something went wrong`}</h1>
        <p>The page could not be written. Try again in a moment.</p>
        <a href="/">Back to the home page</a>
      </section>
    </>
  );
}
