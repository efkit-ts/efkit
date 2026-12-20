import type { PageProps } from "@efkit/ui-platform-react";
import { useDispatcher } from "@efkit/ui-platform-react/hydration";
import { useState } from "react";
import type { UserDto } from "../contracts/dtos/user.dto.js";
import { FindUser } from "../actions/find-user.actions";

/** One user, over the list. A button asks the server through the `FindUser` action. */
export function UserDetail({ data }: PageProps<UserDto | undefined>) {
  const findUser = useDispatcher(FindUser);
  const [where, setWhere] = useState("");
  return (
    <article className="card" role="dialog">
      {data ? (
        <>
          <h3>{data.name}</h3>
          <p>{`${data.role} · ${data.city}`}</p>
          <button
            className="where"
            onClick={async () => {
              const found = await findUser(new FindUser({ id: data.id }));
              setWhere(`${found.name} lives in ${found.city}`);
            }}
          >
            Ask the server
          </button>
          <p className="answer">{where}</p>
        </>
      ) : (
        <>
          <h3>No such user</h3>
          <p>The page's own load found nobody with that id.</p>
        </>
      )}
      <a href="/users">Close</a>
    </article>
  );
}
