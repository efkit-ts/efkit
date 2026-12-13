import { defineArchitecture } from "@efkit/oxlint-plugin";

export function cleanModules(overrides = {}) {
  const neutral = [
    "modules/{module}/contracts/**",
    "modules/{module}/lib/**",
    "contracts/**",
    "lib/**",
  ];
  return defineArchitecture({
    root: "src",
    dependencies: [
      { from: "modules/{module}/domain/**", allow: ["modules/{module}/domain/**", ...neutral] },
      {
        from: "modules/{module}/application/**",
        allow: ["modules/{module}/domain/**", "modules/{module}/application/**", ...neutral],
      },
      {
        from: "modules/{module}/infrastructure/**",
        allow: [
          "modules/{module}/domain/**",
          "modules/{module}/application/**",
          "modules/{module}/infrastructure/**",
          "infrastructure/**",
          "config/**",
          ...neutral,
        ],
      },
      {
        from: "modules/{module}/presentation/**",
        allow: [
          "modules/{module}/domain/**",
          "modules/{module}/application/**",
          "modules/{module}/presentation/**",
          ...neutral,
        ],
      },
    ],
    imports: {
      rules: [
        { from: "modules/*/domain/**", allow: [] },
        { from: "modules/*/application/**", deny: ["@efkit/**", "effect", "effect/**"] },
      ],
    },
    ...overrides,
  });
}
