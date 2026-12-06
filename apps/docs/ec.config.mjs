import { visit } from "unist-util-visit";

export default {
  plugins: [
    {
      name: "focus-code-blocks",
      hooks: {
        postprocessRenderedBlock({ renderData }) {
          let found = false;
          visit(renderData.blockAst, "element", (element) => {
            if (element.tagName === "pre") {
              element.properties.tabIndex = 0;
              found = true;
            }
          });
          if (!found) {
            throw new Error("Code block has no pre element");
          }
        },
      },
    },
  ],
};
