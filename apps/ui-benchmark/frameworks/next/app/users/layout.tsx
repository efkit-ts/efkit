import type { ReactNode } from "react";

export const dynamic = "force-dynamic";

export default function UsersLayout({ children }: { children: ReactNode }) {
  return (
    <section className="users-layout" data-section="Users">
      <h2>Users</h2>
      {children}
    </section>
  );
}
