globalThis.fetch = async () =>
  process.env.MOCK_RELEASE_MISSING === "true"
    ? new Response(null, { status: 404 })
    : new Response(
        JSON.stringify({
          tag_name: "v2.0.1",
          draft: false,
          prerelease: false,
          assets: [{ name: "docs-v2.0.1.tar.gz", digest: `sha256:${"a".repeat(64)}` }],
        }),
        { status: 200 },
      );
