import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/users")({
  loader: () => ({ section: "Users" }),
  component: UsersLayout,
});

function UsersLayout() {
  const { section } = Route.useLoaderData();
  return (
    <section className="users-layout" data-section={section}>
      <h2>{section}</h2>
      <Outlet />
    </section>
  );
}
