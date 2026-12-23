# CLAUDE.md

Agent notes for `aethis-mcp`. Human-facing docs in [README.md](README.md) and [docs.aethis.ai/mcp-server/overview](https://docs.aethis.ai/mcp-server/overview).

## What this is

Node.js MCP server that exposes 36 tools for the Aethis platform so coding agents (Claude Code, Claude Desktop, Cursor, Windsurf) can call `aethis_decide`, `aethis_schema`, `aethis_explain`, `aethis_discover_rulesets`, `aethis_list_rulebooks`, `aethis_generate_and_test`, `aethis_publish`, etc. directly from a conversation. Published to npm as `aethis-mcp`.

Decision tools and `aethis_discover_rulesets` (the public-catalogue browser) work with no API key. Tenant-scoped tools (`aethis_list_projects`, `aethis_list_rulesets`, all authoring) require an API key resolved from the referenced CLI profile or securely supplied process environment.

The documented install path for end users is `aethis mcp install --target <client>` from [aethis-cli](../aethis-cli/) (added in aethis-cli v0.5.0, May 2026). The README's "Manual install" section (`claude mcp add ...` and per-client JSON snippets) is the fallback for users who don't have aethis-cli. When updating install instructions, keep the cli one-liner as the primary path.

## Dev loop

```bash
pnpm install
pnpm run build       # tsc compile
pnpm test            # vitest

# Run against a local aethis-core:
AETHIS_BASE_URL=http://localhost:8080 AETHIS_API_KEY=test node dist/index.js

# Or via npx once published:
npx aethis-mcp
```

## Architecture

The server is a single monolithic module, not a per-tool file tree:

- [src/index.ts](src/index.ts) — everything MCP-facing in one file: the `main()` stdio transport wiring, the `createToolHandlers(client)` factory (every `aethis_*` handler), `registerTools()` / `registerPrompts()` that register them on the `McpServer`, the untrusted-content fencing helpers (`fenceUntrusted`, `UNTRUSTED_PREFACE`), and the output formatters (`formatTestResults`, `formatExplainFailure`, …). The package version is read from `package.json` as `PKG_VERSION`; `dist/index.js` is the published `bin`.
- [src/client.ts](src/client.ts) — `AethisClient`, a thin fetch wrapper with retries/backoff, base-URL validation, and one method per `/api/v1/public/*` endpoint (`AETHIS_BASE_URL` / `AETHIS_API_KEY` config).
- [src/credentials.ts](src/credentials.ts) — paired Aethis credential/endpoint resolution (`resolveCredentials`; `resolveApiKey` is the key-only compatibility wrapper) and per-call LLM-key resolution (`resolveLlmKey`, keychain/env/raw forms).
- [tests/](tests/) — vitest suites (`index.test.ts`, `server.test.ts`, `client.test.ts`, `credentials.test.ts`) that import the exported handlers/formatters and mock the HTTP client.

The server-side HTTP targets are always on aethis-core; this package is a client shim. The tools map 1:1 to public API endpoints plus a few MCP-ergonomics tools (e.g. `aethis_next_question` wraps an incremental decide loop).

## Gotchas

- **The endpoint defaults to `https://api.aethis.ai`.** `AETHIS_PROFILE` pins the saved key/endpoint pair and absolute `XDG_CONFIG_HOME` locates CLI credentials. Explicit `AETHIS_BASE_URL` overrides the endpoint. MCP startup config faults refuse visibly; late login to a changed endpoint requires host restart.
- **Two keys, two places.** `AETHIS_API_KEY` (Aethis platform key) is for all Aethis tool calls. An Anthropic key is used only by LLM-backed authoring tools, and only when the **user** configured one for Aethis. The server never stores either.
- **Provider keys are explicit user configuration (v0.19+).** `resolveLlmKey` (`src/credentials.ts`) reads an env var only when the user names it in the server config via `AETHIS_ANTHROPIC_KEY_ENV`; a tool-call `anthropic_key_env` that differs is refused (`LlmKeyNotPermittedError`), because the host model, not the user, chooses tool arguments. Also accepted: `anthropic_key_keychain` (an entry the user created) and the deprecated raw `anthropic_key`. `openai_key` and any non-`sk-ant-` value are refused locally. DeepSeek generation (`model: "deepseek-flash"`) reads only the variable named in `AETHIS_DEEPSEEK_KEY_ENV`. Error text addresses the user and must never suggest an argument for the model to retry with. `ok()`/`err()` mask key-shaped text via `src/redact.ts` — every tool result passes through them. Reuse the `llmKeyFields` zod chunk on any new authoring tool; the gate is `tests/llm-key-boundary.test.ts`.
- **Untrusted-content fencing (GHSA-ph7q-r9q4-922g, v0.5+; JSON-passthrough closed in v0.16 / aethis-mcp#45).** Tool output handed back to the LLM must wrap any API-supplied free-text field in an `<api_response>` fence. Two paths: (a) a **raw JSON passthrough** returns `okData(result)` (not `ok(fmt(result))`) — `fenceData` wraps the whole serialized blob in one fence with `UNTRUSTED_PREFACE`, so every leaf is covered at once; (b) a handler that **interpolates** a server-returned natural-language field into `lines.push(...)` fences that field with `fenceUntrusted(label, value)`. Identifier-shaped fields (IDs, enum values, weights) don't need the treatment. The deterministic gate is `tests/untrusted-fencing.test.ts`: it drives **every** tool with taint sentinels and fails if any free-text leaf escapes a fence — so a new tool that emits server free-text bare fails CI by design. Never reintroduce a bare `ok(fmt(result))`.
- **Tool capability annotations (v0.16, aethis-mcp#45).** Every tool's auth + mutation profile lives in the `TOOL_CAPABILITIES` registry (`src/index.ts`); `toolAnnotations(name)` derives the MCP `readOnlyHint`/`destructiveHint`/`openWorldHint` passed at registration. `tests/tool-capabilities.test.ts` enforces (1) no anonymous/no-key tool is mutating, (2) the registry's `auth` matches which handlers actually call `requireAuth`, (3) `mutating` matches the HTTP verbs the handler's client calls send, and (4) `destructive` matches the test's reviewed `REPLACES_STORED` / `ADDS_ONLY` lists of client methods. `mutating` covers spending the user's provider key as well as writing. A new non-GET client method counts as a write unless it is added to that test's `READ_ONLY_NON_GET` list with a reason. Add a new tool ⇒ add its `TOOL_CAPABILITIES` entry, its `tool-endpoint-map.ts` entry, and a `tests/untrusted-fencing.test.ts` case in the same change.
- **`server.json` + `tool-inventory.json` are generated, drift-guarded (v0.16, aethis-mcp#66).** `server.json` (the MCP Registry record) is derived from `package.json` — bump the version, then `npm run sync:server-json`; `check:server-json` fails CI on drift. `tool-inventory.json` is generated by `npm run gen:inventory` from the tool surface; `check:inventory` fails CI on drift. Both checks also run inside `npm test`. Release machinery: `scripts/build-release-artefact.mjs` (unprivileged tarball+SBOM+digest) and `.github/workflows/release.yml` (protected multi-environment publish). See [docs/RELEASE.md](docs/RELEASE.md).
- **Slug resolution is client-side for `aethis_explain_failure`.** The REST endpoint doesn't yet resolve slugs on `/explain-failure`, so the MCP tool resolves slug → bundle_id via a `/bundles/{id}/schema` probe first. Don't break this without checking the upstream fix has landed.
- **Version bump rule.** Published npm package — bump `package.json` and update `CHANGELOG.md` on every change, per `.claude/rules/public-repos.md`.
- **Tool naming convention.** Every tool starts with `aethis_` to avoid collision with other MCP servers running in the same client. Keep it.

## Testing

Three tiers:

- **Mocked unit suites** (`tests/{index,client,credentials,server}.test.ts`) — mock the HTTP client and assert the produced request shape and the LLM-facing output. These are the fast PR gate; keep them mocked.
- **Drift suite** (`tests/drift.test.ts`) — runs in the PR gate (`npm test`) and nightly. Compares each of the 36 tools' zod input schemas against the **deployed staging OpenAPI document** (the oracle — no vendored schema copy). The one hand-maintained artefact is [`tests/tool-endpoint-map.ts`](tests/tool-endpoint-map.ts): the tool → engine-operation correspondence plus field renames (e.g. `feedback → guidance_text`). **When you add, remove, or rename a tool or one of its input fields, update that map in the same change** — an unmapped tool or unclassified field fails the suite by design. PR runs tolerate a genuinely unreachable staging (loud warning); nightly (`DRIFT_NETWORK_REQUIRED=1`) fails red. Run locally: `npm run test:drift`.
- **Staging integration lane** (`tests/integration/`, nightly `staging-integration.yml`) — runs the **built** server as a subprocess with a freshly minted staging key and drives it over the real MCP protocol (`tools/list`, read-only core loop, `aethis_decide`, invalid-key negative path). Excluded from the default `npm test`; run with `npm run test:integration` and `CLERK_SECRET_KEY_DEV_TOOLS` + `CLERK_E2E_DX_USER_ID` set (mint path is Clerk dev-tools JWT → self-serve key on `staging.api.aethis.ai`, revoked in teardown). Staging only, never prod.

## See also

- Public MCP docs: [docs.aethis.ai/mcp-server](https://docs.aethis.ai/mcp-server/overview)
- Tools reference (all 36): [docs.aethis.ai/mcp-server/tools](https://docs.aethis.ai/mcp-server/tools)
- Workspace operational index: [../docs/OPERATIONAL_INDEX.md](../docs/OPERATIONAL_INDEX.md)
