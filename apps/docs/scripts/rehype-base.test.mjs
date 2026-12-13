import assert from "node:assert/strict";
import { test } from "node:test";
import { rehypeBase } from "../src/rehype-base.mjs";

await test("release documentation links to the tagged source without changing unrelated links", () => {
  const tree = {
    children: [
      { type: "element", properties: { href: "/guide/" } },
      {
        type: "element",
        properties: { href: "https://github.com/efkit-ts/efkit/tree/main/packages/core/core" },
      },
      { type: "element", properties: { href: "https://github.com/other/project/blob/main/file" } },
    ],
  };
  rehypeBase({ base: "/efkit/v1", releaseTag: "v1.2.3" })(tree);
  assert.equal(tree.children[0].properties.href, "/efkit/v1/guide/");
  assert.equal(
    tree.children[1].properties.href,
    "https://github.com/efkit-ts/efkit/tree/v1.2.3/packages/core/core",
  );
  assert.equal(tree.children[2].properties.href, "https://github.com/other/project/blob/main/file");
});

await test("development documentation keeps source links on main", () => {
  const tree = {
    type: "element",
    properties: { href: "https://github.com/efkit-ts/efkit/blob/main/README.md" },
  };
  rehypeBase({ base: "/efkit" })(tree);
  assert.equal(tree.properties.href, "https://github.com/efkit-ts/efkit/blob/main/README.md");
});
