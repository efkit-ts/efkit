import type { UserDto } from "../../../../contracts/dtos/user.dto.js";

const users: readonly UserDto[] = [
  { id: "1", name: "Ada Lovelace", role: "Mathematician", city: "London" },
  { id: "2", name: "Grace Hopper", role: "Rear admiral", city: "New York" },
  {
    id: "3",
    name: "Katherine Johnson",
    role: "Space mathematician",
    city: "White Sulphur Springs",
  },
  { id: "4", name: "Margaret Hamilton", role: "Software engineer", city: "Paoli" },
];

export class UsersService {
  list(): readonly UserDto[] {
    return users;
  }

  find(id: string): UserDto | undefined {
    return users.find((user) => user.id === id);
  }
}
