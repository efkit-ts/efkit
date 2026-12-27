import { Outlet } from "react-router";

export function loader() {
  return { section: "Users" };
}

export default function UsersLayout() {
  return (
    <section className="users-layout" data-section="Users">
      <h2>Users</h2>
      <Outlet />
    </section>
  );
}
