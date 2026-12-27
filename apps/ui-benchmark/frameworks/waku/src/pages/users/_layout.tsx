import type { ReactNode } from "react";

export default async function UsersLayout({ children }: { readonly children: ReactNode }) {
  return (
    <section className="users-layout" data-section="Users">
      <h2>Users</h2>
      {children}
    </section>
  );
}

export const getConfig = async () => ({ render: "dynamic" }) as const;
