export interface BenchmarkUser {
  readonly id: string;
  readonly name: string;
  readonly city: string;
}

export const site = {
  name: "Efkit UI Benchmark",
  visitors: 1234,
} as const;

export const users: readonly BenchmarkUser[] = [
  { id: "1", name: "Ada Lovelace", city: "London" },
  { id: "2", name: "Alan Turing", city: "London" },
  { id: "3", name: "Grace Hopper", city: "New York" },
  { id: "4", name: "Katherine Johnson", city: "White Sulphur Springs" },
  { id: "5", name: "Edsger Dijkstra", city: "Rotterdam" },
  { id: "6", name: "Barbara Liskov", city: "Los Angeles" },
  { id: "7", name: "Donald Knuth", city: "Milwaukee" },
  { id: "8", name: "Margaret Hamilton", city: "Paoli" },
  { id: "9", name: "Ken Thompson", city: "New Orleans" },
  { id: "10", name: "Dennis Ritchie", city: "Bronxville" },
  { id: "11", name: "Radia Perlman", city: "Portsmouth" },
  { id: "12", name: "Leslie Lamport", city: "New York" },
  { id: "13", name: "Frances Allen", city: "Peru" },
  { id: "14", name: "Lynn Conway", city: "Mount Vernon" },
  { id: "15", name: "Mary Keller", city: "Cleveland" },
  { id: "16", name: "Tim Berners-Lee", city: "London" },
  { id: "17", name: "Vint Cerf", city: "New Haven" },
  { id: "18", name: "Bob Kahn", city: "New York" },
  { id: "19", name: "Sophie Wilson", city: "Leeds" },
  { id: "20", name: "Steve Wozniak", city: "San Jose" },
];

export function filteredUsers(filter: string | null | undefined): readonly BenchmarkUser[] {
  const needle = filter?.trim().toLowerCase();
  if (!needle) {
    return users;
  }
  return users.filter(
    (user) => user.name.toLowerCase().includes(needle) || user.city.toLowerCase().includes(needle),
  );
}

export function findUser(id: string | null | undefined): BenchmarkUser | undefined {
  return users.find((user) => user.id === id);
}

/** How long the streamed region waits before its content is ready. */
export const streamDelayMs = 100;

/** Server-side state mutated by the action page; one instance per server process. */
export const counter = { value: 0 };

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
