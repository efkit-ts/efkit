/** Lists a repository's published GitHub releases, following pagination. */
export async function listReleases(repository, token) {
  const releases = [];
  for (let page = 1; ; page++) {
    const response = await fetch(
      `https://api.github.com/repos/${repository}/releases?per_page=100&page=${page}`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28",
        },
        signal: AbortSignal.timeout(30_000),
      },
    );
    if (!response.ok) {
      throw new Error(`Could not list GitHub releases: HTTP ${response.status}`);
    }
    const batch = await response.json();
    if (!Array.isArray(batch)) {
      throw new TypeError("Invalid GitHub releases response");
    }
    releases.push(...batch);
    if (batch.length < 100) {
      return releases;
    }
  }
}
