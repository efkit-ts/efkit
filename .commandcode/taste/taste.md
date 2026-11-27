# Taste

## API design

- Wants declarative options to support a lazy form everywhere — any API that takes a static config should also accept `{ useFactory: () => config, inject: [] }`, applied uniformly across all modules rather than added per-feature. Confidence: 0.7

## Workflow

- Always recheck after finishing fixes — re-run the checks and re-pull diagnostics every time before declaring a task done; never report completion based on earlier verification results. Confidence: 0.95
- Verify lint/quality work against IDE diagnostics (e.g., SonarLint), not only CLI-run lint rules — IDE extensions surface rules the CLI config misses. Confidence: 0.65
