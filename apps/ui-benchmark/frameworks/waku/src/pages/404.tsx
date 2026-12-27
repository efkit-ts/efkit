export default async function NotFoundPage() {
  return (
    <article className="page error-page">
      <h1 className="error-status">Error 404</h1>
      <p className="error-message">Not Found</p>
    </article>
  );
}

export const getConfig = async () => ({ render: "dynamic" }) as const;
