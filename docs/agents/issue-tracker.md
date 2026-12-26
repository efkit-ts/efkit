# Issue tracker: GitHub REST API

Issues and specs for this repo live as GitHub issues. Use the GitHub REST API with `curl`; the
repository's root guidance prohibits the `gh` CLI.

Use `https://api.github.com/repos/efkit-ts/efkit` as the API base. Send
`Accept: application/vnd.github+json` and `X-GitHub-Api-Version: 2022-11-28`. For authenticated
writes, provide a token for this repository through a local environment variable or approved
credential store; never commit or paste credentials. Public reads may work without authentication.

## Conventions

- **Create an issue**: `POST /issues` with a JSON body containing `title` and `body` (and `labels`
  when applicable).
- **Read an issue**: `GET /issues/<number>`; read comments with `GET /issues/<number>/comments`.
- **List issues**: `GET /issues?state=open` with optional `labels`; exclude results containing
  `pull_request` when listing issues.
- **Comment on an issue**: `POST /issues/<number>/comments` with a `body`.
- **Apply or remove labels**: `POST /issues/<number>/labels` to add labels;
  `DELETE /issues/<number>/labels/<name>` to remove one.
- **Close**: `PATCH /issues/<number>` with `state: closed` and an appropriate `state_reason`.
- **Make an issue a sub-issue of a parent**: use GitHub's sub-issue API with the child's numeric
  database ID. If unavailable, put `Part of #<parent>` at the top of the child body.
- **Blocking**: use GitHub's native issue dependency API to add the blocker's numeric database ID to
  the child's `blocked_by` dependencies. If unavailable, put `Blocked by: #<n>, #<n>` at the top of
  the child body. A ticket is unblocked when every blocker is closed.
- **Roadmap mirror**: issue #70 holds the body of `docs/roadmap.md`. After any change to that file:
  1. `PATCH /issues/70` with the file as `body`.
  2. Rewrite each relative link to
     `https://github.com/efkit-ts/efkit/blob/next/<path from the repository root>`.
  3. Join the wrapped lines of each paragraph and list item into one line, because GitHub renders a
     single line break in an issue as a hard break. Leave code blocks, tables and headings
     unchanged; every code fence names its language.
  4. Read the issue back to confirm.
- **Count open blockers**: use the issue dependency summary's `blocked_by` count; when reading
  dependency nodes, count only open issues.

Infer the repository from `origin` (`efkit-ts/efkit`). File issues only in this repository.

## Pull requests as a triage surface

**PRs as a request surface: no.** Set this to `yes` only if this repo decides to triage external PRs as feature requests.

## When a skill says “publish to the issue tracker”

Create a GitHub issue.

## When a skill says “fetch the relevant ticket”

Read the issue and its comments as described above.

## Wayfinding operations

- **Map**: one issue labelled `wayfinder:map`, holding Notes / Decisions-so-far / Fog.
- **Child ticket**: a sub-issue linked to the map, labelled `wayfinder:<type>`
  (`research`/`prototype`/`grilling`/`task`). If sub-issues are unavailable, use a task list in the
  map and put `Part of #<map>` in the child body. Once claimed, assign it to the driving developer.
- **Blocking**: use native issue dependencies; fall back to a `Blocked by: #<n>, #<n>` line if
  unavailable.
- **Frontier**: the first open, unassigned, unblocked child in map order.
- **Claim**: assign the child to the authenticated user; this is the session's first write.
- **Resolve**: comment with the answer, close the issue, then append a context pointer (gist + link)
  to the map's Decisions-so-far.
