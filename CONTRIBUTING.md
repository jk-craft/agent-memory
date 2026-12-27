# Contributing to Agent Memory

Thank you for your interest in contributing to **Agent Memory**!

## Core Design Principles

Before submitting a PR, please keep these architectural invariants in mind:

1. **Zero Runtime Dependencies in Root Package**: Root `package.json` must remain dependency-free so `npx -y github:jk-craft/agent-memory` stays lightweight (~299 KB) and boots instantly on Node.js 24 (`node:sqlite` + built-in FTS5).
2. **Human-Governed Immutable Memory**: Never auto-publish captured candidates without explicit human review. Memories are leads, not blind truth.
3. **Zero Secrets on Disk**: Never store webhook URLs, API tokens, or signing secrets in `config.json`. Only store environment variable names (`webhookEnv`, `secretEnv`).
4. **No Input Echo on Security Errors**: Validation and security errors must never echo raw user inputs, paths, or suspected credentials.

---

## Local Development

### Prerequisites
- **Node.js 24+** (for built-in `node:sqlite` with FTS5)
- macOS, Linux, or Windows

### Run All Tests & Benchmark

```bash
npm test
npm run benchmark
```

All test suites live under `tests/*.test.cjs` using Node's native `node:test` runner (zero test-framework dependencies).

### Develop the Local Web Workbench (`web/`)

The Web UI source lives under `web/` (React 19 + Radix UI / shadcn/ui + Tailwind CSS v4 + Vite) and compiles via `vite-plugin-singlefile` into the prebuilt zero-runtime-dep bundle at `scripts/ui-dist/index.html`.

```bash
# Install frontend dev dependencies (only needed when editing web/)
npm --prefix web install

# Rebuild the single-file bundle served by `agent-memory ui`
npm run ui:build

# Start the local workbench server
node scripts/ui.cjs --port 3456 --no-open
```

> If you modify files in `web/`, commit the rebuilt `scripts/ui-dist/index.html` alongside your changes so `npx` users require zero build step.

### Adding a New Office / IM Plugin

1. Create `plugins/<platform>.cjs` exporting `meta`, `validateUrl`, `buildRequest`, and `checkResponse` (use `plugins/feishu.cjs` or `plugins/slack.cjs` as a reference).
2. Enforce strict HTTPS domain/path allowlists and platform payload/byte limits (never bypass SSRF protections in `plugins/common.cjs`).
3. Register the plugin in `plugins/index.cjs` and add full unit + dry-run tests in `tests/plugins.test.cjs`.
4. Document the official endpoint and signing rules in `plugins/README.md`.

---

## Pull Request Checklist

- [ ] `npm test` passes with zero failures
- [ ] If `web/` changed, `npm run ui:build` succeeded and `scripts/ui-dist/index.html` is updated
- [ ] `npm pack --dry-run` contains no `tests/`, `.agent-memory/`, or secret files
- [ ] Docs (`README.md`, `README.zh-CN.md`, `plugins/README.md`, `CHANGELOG.md`) are updated if behavior changed
