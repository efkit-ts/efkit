function naming(prefix = "") {
  return [
    {
      files: `${prefix}**/{kind}/*.ts`,
      match: "*.{kind}.ts",
      ignore: [
        `${prefix}**/services/*.ts`,
        `${prefix}**/contracts/**`,
        ...(prefix ? [] : ["**/*.module.ts"]),
      ],
      allowBarrels: true,
    },
    { files: `${prefix}**/services/*.ts`, match: "*.service.ts", allowBarrels: true },
    { files: `${prefix}**/contracts/*.ts`, match: "index.ts", allowBarrels: true },
    {
      files: `${prefix}**/contracts/{kind}/**/*.ts`,
      match: "*.{kind}.ts",
      ignore: [
        `${prefix}**/contracts/dtos/**`,
        `${prefix}**/contracts/consts/**`,
        `${prefix}**/contracts/abstracts/**`,
      ],
      allowBarrels: true,
    },
    { files: `${prefix}**/contracts/dtos/**/*.ts`, match: "*.dto.ts", allowBarrels: true },
    {
      files: `${prefix}**/contracts/abstracts/**/*.ts`,
      match: "*.abstract.ts",
      allowBarrels: true,
    },
    { files: `${prefix}**/contracts/consts/**/*.ts`, match: "*.enum.ts", when: "enum" },
  ];
}

function declarations() {
  return [
    { files: "**/types/**", allow: ["type"], typeOnlyImports: true },
    { files: "**/contracts/**", allow: ["type", "const", "enum", "abstract"], nonExecutable: true },
    { files: "**/contracts/dtos/**", allow: ["type"], typeOnlyImports: true },
    { files: "**/contracts/consts/**", allow: ["const", "enum"] },
    { files: "**/contracts/abstracts/**", allow: ["abstract"] },
  ];
}

function imports() {
  return {
    dynamic: "deny",
    unresolved: "deny",
    outsideRoot: "deny",
    declaredDependencies: true,
    noSelfImport: true,
    rules: [
      { from: "**", deny: ["**/src/**", "**/dist/**"] },
      { from: "**/lib/**", deny: ["@effex/**"] },
    ],
  };
}

export const conventions = { naming, declarations, imports };
