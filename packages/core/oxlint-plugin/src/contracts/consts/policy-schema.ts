const strings = { type: "array", items: { type: "string" } };
const kinds = { enum: ["type", "const", "enum", "abstract", "class", "function"] };
const disabled = { const: false };
const direction = {
  from: { type: "string" },
  ignore: strings,
  allow: strings,
  allowTypeOnly: strings,
  deny: strings,
};

export const policySchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    root: { type: "string", minLength: 1 },
    ignore: strings,
    locations: {
      anyOf: [
        disabled,
        {
          type: "object",
          required: ["allow"],
          additionalProperties: false,
          properties: { allow: strings, allowBarrels: { type: "boolean" } },
        },
      ],
    },
    naming: {
      anyOf: [
        disabled,
        {
          type: "array",
          items: {
            type: "object",
            required: ["files", "match"],
            additionalProperties: false,
            properties: {
              files: { type: "string" },
              match: { type: "string" },
              ignore: strings,
              when: kinds,
              allowBarrels: { type: "boolean" },
            },
          },
        },
      ],
    },
    declarations: {
      anyOf: [
        disabled,
        {
          type: "array",
          items: {
            type: "object",
            required: ["files", "allow"],
            additionalProperties: false,
            properties: {
              files: { type: "string" },
              allow: { type: "array", items: kinds },
              typeOnlyImports: { type: "boolean" },
              nonExecutable: { type: "boolean" },
            },
          },
        },
      ],
    },
    dependencies: {
      anyOf: [
        disabled,
        {
          type: "array",
          items: {
            type: "object",
            required: ["from"],
            additionalProperties: false,
            properties: direction,
          },
        },
      ],
    },
    imports: {
      anyOf: [
        disabled,
        {
          type: "object",
          additionalProperties: false,
          properties: {
            rules: {
              type: "array",
              items: {
                type: "object",
                required: ["from"],
                additionalProperties: false,
                properties: { ...direction, typeOnly: { type: "boolean" } },
              },
            },
            dynamic: { enum: ["allow", "deny"] },
            unresolved: { enum: ["allow", "deny"] },
            outsideRoot: { enum: ["allow", "deny"] },
            declaredDependencies: { type: "boolean" },
            bundledDependencies: { type: "array", items: { type: "string" } },
            generatedModules: { type: "array", items: { type: "string" } },
            noSelfImport: { type: "boolean" },
          },
        },
      ],
    },
  },
};
