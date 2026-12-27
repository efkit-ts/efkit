import { usePageContext } from "vike-react/usePageContext";

export function Page() {
  const pageContext = usePageContext();
  const notFound = pageContext.is404;
  return (
    <article className="page error-page">
      <h1 className="error-status">{notFound ? "Error 404" : "Error 500"}</h1>
      <p className="error-message">{notFound ? "Not Found" : "Server Error"}</p>
    </article>
  );
}
