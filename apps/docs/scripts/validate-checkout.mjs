import { execFileSync } from "node:child_process";

export function validateCheckout(root, tag) {
  const git = (...args) =>
    execFileSync(
      "git", // NOSONAR: developer toolchain, PATH is trusted
      args,
      {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    ).trim();
  const head = git("rev-parse", "--verify", "HEAD");
  const tagged = git("rev-parse", "--verify", `refs/tags/${tag}^{commit}`);
  if (head !== tagged) {
    throw new Error(`Checkout does not match the snapshot tag: ${tag}`);
  }
  if (git("status", "--porcelain", "--untracked-files=normal")) {
    throw new Error("The release checkout must be clean");
  }
}
