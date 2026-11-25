# Development conventions

- Use feature modules and isolate provider-specific integrations.
- Keep route handlers thin and validate all inputs on the server.
- Keep credentials server-only; never enable live sessions before admission and termination controls are verified.
- Reuse UI primitives through composition.
- Keep private documentation and temporary experiments outside tracked files.
- Run typecheck, tests and build before claiming verification.
