import { setTimeout as delay } from "node:timers/promises";

const {
  GITHUB_REPOSITORY: repository,
  GITHUB_TOKEN: token,
  GITHUB_SHA: sha,
  GITHUB_REF_NAME: branch,
} = process.env;
if (
  !repository ||
  !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository) ||
  !token ||
  !/^[a-f0-9]{40}$/.test(sha || "") ||
  !["main", "next"].includes(branch)
) {
  throw new Error("A repository, token, commit and release branch are required");
}

for (let attempt = 0; attempt < 270; attempt++) {
  const url = new URL(`https://api.github.com/repos/${repository}/actions/workflows/ci.yml/runs`);
  url.searchParams.set("head_sha", sha);
  url.searchParams.set("branch", branch);
  url.searchParams.set("event", "push");
  url.searchParams.set("per_page", "100");
  const response = await fetch(url, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(`Could not check CI for ${sha}: HTTP ${response.status}`);
  }
  const body = await response.json();
  if (!Array.isArray(body.workflow_runs)) {
    throw new TypeError("Invalid GitHub Actions response");
  }
  const runs = body.workflow_runs
    .filter((run) => run.head_sha === sha && run.head_branch === branch && run.event === "push")
    .sort((a, b) => b.id - a.id);
  const run = runs[0];
  if (run?.status === "completed") {
    if (run.conclusion !== "success") {
      throw new Error(`CI for ${sha} did not succeed: ${run.conclusion}`);
    }
    console.log(`CI ${run.id} passed for ${sha}`);
    process.exit(0);
  }
  await delay(10_000);
}
throw new Error(`Timed out waiting for CI for ${sha}`);
