// Refreshes the contributors the documentation and the README show, from the repository's
// contributor list on GitHub. Bots are left out. Set GITHUB_TOKEN to raise the API rate limit.
// Usage: node scripts/contributors.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import { formatMarkdown } from "./format-markdown.mjs";

const repository = "efkit-ts/efkit";
const data = "apps/docs/src/data/contributors.json";
const readme = "README.md";
const start = "<!-- contributors:start -->";
const end = "<!-- contributors:end -->";
const check = process.argv.includes("--check");
const headers = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
};
if (process.env.GITHUB_TOKEN) {
  headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
}

async function get(url) {
  const response = await fetch(url, { headers });
  if (!response.ok) {
    throw new Error(`GitHub answered ${response.status} for ${url}`);
  }
  return response.json();
}

async function listContributors() {
  const users = [];
  for (let page = 1; ; page++) {
    const batch = await get(
      `https://api.github.com/repos/${repository}/contributors?per_page=100&anon=0&page=${page}`,
    );
    users.push(...batch.filter((user) => user.type === "User"));
    if (batch.length < 100) {
      return users;
    }
  }
}

let previous = [];
try {
  previous = JSON.parse(readFileSync(data, "utf8"));
} catch {
  // The first run has nothing to reuse.
}
const known = new Map(previous.map((person) => [person.login, person]));
const people = await Promise.all(
  (await listContributors()).map(async ({ login, contributions }) => {
    // The list has no display name; only a contributor new to the file needs a profile request.
    let person = known.get(login);
    if (!person) {
      const profile = await get(`https://api.github.com/users/${login}`);
      person = { name: profile.name ?? login, avatar: profile.avatar_url, url: profile.html_url };
    }
    return { login, ...person, contributions };
  }),
);
const json = `${JSON.stringify(people, null, 2)}\n`;
const text = readFileSync(readme, "utf8");
const opening = text.indexOf(start);
const closing = text.indexOf(end);
if (opening === -1 || closing === -1 || closing < opening) {
  throw new Error(`README.md must contain ${start} and ${end}`);
}
const avatars = people
  .map(
    (person) =>
      `<a href="${person.url}" rel="noopener" title="${person.name} (@${person.login})"><img src="${person.avatar}&s=64" alt="" width="48" height="48" /></a>`,
  )
  .join("\n");
const updated = formatMarkdown(
  `${text.slice(0, opening + start.length)}\n${avatars}\n${text.slice(closing)}`,
);
if (check) {
  const current = readFileSync(data, "utf8");
  if (current !== json || text !== updated) {
    console.error("The contributor list is out of date. Run node scripts/contributors.mjs");
    process.exit(1);
  }
  console.log(
    `The contributor list is up to date (${people.length} contributor${people.length === 1 ? "" : "s"}).`,
  );
} else {
  writeFileSync(data, json);
  writeFileSync(readme, updated);
  console.log(
    `Listed ${people.length} contributor${people.length === 1 ? "" : "s"} in ${data} and ${readme}.`,
  );
}
