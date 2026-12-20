export async function verifyPublication(packages, fetchImpl = fetch) {
  await Promise.all(
    Object.entries(packages).map(async ([name, record]) => {
      const url = `https://registry.npmjs.org/${encodeURIComponent(name)}/${encodeURIComponent(record.version)}`;
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(15_000) });
      if (!response.ok) {
        throw new Error(
          `Registry lookup failed for ${name}@${record.version}: HTTP ${response.status}`,
        );
      }
      const published = await response.json();
      if (
        published.name !== name ||
        published.version !== record.version ||
        published.dist?.integrity !== record.integrity
      ) {
        throw new Error(
          `Published package does not match the verified artifact: ${name}@${record.version}`,
        );
      }
    }),
  );
}
