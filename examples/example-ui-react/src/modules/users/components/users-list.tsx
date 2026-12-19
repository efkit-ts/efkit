import type { PageProps } from "@efkit/ui-platform-react";
import { useRouter } from "@efkit/ui-platform-react/router";
import type { UserDto } from "../contracts/dtos/user.dto.js";

/** The list on `/users`; the page of `/users/:id` renders as its `details` slot, over the list that stays. */
export function UsersList({ data, slots }: PageProps<readonly UserDto[], "details">) {
  const router = useRouter();
  return (
    <>
      <ul className="list">
        {data.map((user) => (
          <li
            key={user.id}
            className={router.isCurrent("/users/:id", { params: { id: user.id } }) ? "current" : ""}
          >
            <a href={`/users/${user.id}`}>{user.name}</a>
            <span>{user.role}</span>
          </li>
        ))}
      </ul>
      {slots.details ? <div className="backdrop">{slots.details}</div> : null}
    </>
  );
}
