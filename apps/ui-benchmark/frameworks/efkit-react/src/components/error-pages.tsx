import type { ErrorPageProps } from "@efkit/ui-platform-react";

export function NotFoundPage({ status }: ErrorPageProps) {
  return (
    <article className="page error-page">
      <h1 className="error-status">{`Error ${status}`}</h1>
      <p className="error-message">Not Found</p>
    </article>
  );
}

export function ServerErrorPage({ status }: ErrorPageProps) {
  return (
    <article className="page error-page">
      <h1 className="error-status">{`Error ${status}`}</h1>
      <p className="error-message">Server Error</p>
    </article>
  );
}

export function ErrorTrigger() {
  return <p>never rendered</p>;
}
