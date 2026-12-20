import { visit } from "unist-util-visit";

function isCode(node) {
  return node?.type === "element" && node.tagName === "code";
}

function isCodeLink(node) {
  return (
    node?.type === "element" &&
    node.tagName === "a" &&
    node.children.length === 1 &&
    isCode(node.children[0])
  );
}

function textOf(node) {
  return node.type === "text" ? node.value : (node.children ?? []).map(textOf).join("");
}

function headingLevel(node) {
  return Number(/^h([1-6])$/.exec(node?.tagName)?.[1] ?? 0);
}

function endsSection(node, depth) {
  const level = headingLevel(node);
  return !node || node.tagName === "hr" || (level > 0 && level <= depth);
}

function signatureNames(block) {
  const parts = block.children.find((child) => child.tagName === "p")?.children ?? [];
  const name = parts.findIndex((part) => part.tagName === "strong");
  const generics = parts[name + 1];
  if (name !== -1 && generics?.type === "text" && /^\s*(?:[:=]\s*)?</.test(generics.value)) {
    return new Set(
      parts
        .slice(name + 2)
        .filter(isCode)
        .map(textOf),
    );
  }
}

function removeRepeatedNames(blocks, index, level, declared, removed) {
  const depth = Math.min(level + 1, 6);
  // TypeDoc also uses h6 for entries below a h6 section heading.
  const isEntry = (node) =>
    headingLevel(node) === depth && (depth > level || declared?.has(textOf(node)));
  let end = index + 1;
  for (; !endsSection(blocks[end], level) || isEntry(blocks[end]); end++) {
    const entry = blocks[end];
    const detail = blocks[end + 1];
    if (
      isEntry(entry) &&
      detail?.tagName === "p" &&
      detail.children.length === 1 &&
      isCode(detail.children[0]) &&
      textOf(detail) === textOf(entry)
    ) {
      removed.add(detail);
      if (declared?.has(textOf(entry)) && endsSection(blocks[end + 2], depth)) {
        removed.add(entry);
      }
    }
  }
  if (end > index + 1 && blocks.slice(index + 1, end).every((node) => removed.has(node))) {
    removed.add(blocks[index]);
  }
}

function compactTypeParameters(tree) {
  const blocks = tree.children.filter((node) => node.type !== "text" || node.value.trim());
  const removed = new Set();
  let declared;
  for (const [index, block] of blocks.entries()) {
    const level = headingLevel(block);
    if (level && textOf(block) === "Type Parameters") {
      removeRepeatedNames(blocks, index, level, declared, removed);
    }
    if (block.tagName === "blockquote") {
      declared = signatureNames(block);
    } else if (level || block.tagName === "hr") {
      declared = undefined;
    }
  }
  tree.children = tree.children.filter((node) => !removed.has(node));
}

function groupGenericType(node) {
  const parts = node.children;
  if (
    !parts.some((part) => part.type === "text" && part.value.includes("<")) ||
    !parts.some((part) => part.type === "text" && part.value.includes(">")) ||
    !parts.every(
      (part) =>
        isCode(part) ||
        isCodeLink(part) ||
        (part.type === "text" &&
          /^(?:[\s<>,.[\]{}():=|&?]|\b(?:readonly|keyof|typeof|infer|new|is|extends)\b)*$/.test(
            part.value,
          )),
    )
  ) {
    return;
  }
  const children = parts.flatMap((part) => {
    if (isCode(part)) {
      return part.children;
    }
    if (isCodeLink(part)) {
      return [{ ...part, children: part.children[0].children }];
    }
    return [part];
  });
  node.children = [{ type: "element", tagName: "code", properties: {}, children }];
}

export function rehypeApiReference() {
  return (tree, file) => {
    if (!file.path || !/(?:^|\/)content\/docs\/api\//.test(file.path.replaceAll("\\", "/"))) {
      return;
    }
    compactTypeParameters(tree);
    visit(tree, "element", (node) => {
      if (node.tagName === "p" || node.tagName === "li") {
        groupGenericType(node);
      }
    });
  };
}
