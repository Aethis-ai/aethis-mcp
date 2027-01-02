# Changelog

## Unreleased

- Removed an unused pull request review workflow. The package is unchanged.

## 0.25.1 (unreleased)

- **Fixed:** `aethis_set_field_spec` and `aethis_validate_fields` silently dropped any field property their input schema did not list, such as `value_space`, `enum_labels`, `canonical_field` and `options_by`, and reported success. They now send every property to the API, which applies the ones it knows and rejects the rest (#74).
- **Fixed:** a request the API refused as invalid showed only `HTTP 422`. The error now says where each problem is and what it is.
- **Fixed:** while rules were generating, the progress line was cut at 120 characters, which usually removed what the API said it had last rejected. That part of the line is now kept, up to 300 characters.

## 0.25.0 (2026-12-23)

- **Changed:** `aethis_discover_sections`, `aethis_discover_fields` and `aethis_review_project` are no longer labelled read-only. They write to the server or can spend your model provider key, so your client may now ask before running them (#70).
- **Changed:** `aethis_publish`, `aethis_update_rulebook`, `aethis_set_field_spec` and `aethis_set_bundle_contract` are labelled destructive, because each replaces something already stored.
- **Fixed:** the `aethis_publish` description and refusal message said `force=true` publishes a ruleset with failing tests. It does not: the tests still run, `force` only ignores a failing result from this server's own run, and the API still refuses.
- **Tests:** the check that a read-only tool never writes now reads the HTTP verb each client method sends instead of matching on its name, and fails for any new non-GET method that has not been reviewed. A second check does the same for the destructive label.
- **Docs:** the README quick start shows a real response from the concessionary travel pass ruleset, states the limits for calls without a key, lists what leaves your machine (including a DeepSeek key when you use that model), and says which decisions accept ISO dates. The tools table lists all 36 tools.
- **Docs:** decision-speed figures are removed from the prompts and `docs/` because they are unverified. Accuracy and audit-trail wording in `docs/` is corrected, and tool descriptions use a neutral rulebook example.

## 0.24.8 (2026-12-17)

- Maintenance only; no change to the server, its tools or the accepted authoring models. `scripts/gen-authoring-models.mjs` no longer looks for an engine checkout at a fixed relative path. By default it checks the committed `authoring-models.source.json` and generated `authoring-models.ts` against each other. To compare with the engine, pass its source explicitly with `--engine-source <path>` or `AETHIS_AUTHORING_MODELS_SOURCE`; a configured source that is missing, empty or has no `AuthoringModel` Literal is an error. The generated files no longer record a filesystem path. A dependency-free `node --test` suite (`npm run test:scripts`, also run by `npm test`) covers the generator.

## 0.24.7 (2026-12-04)

- The authoring-model union is generated from aethis-core's `AuthoringModel`: `aethis_generate_and_test` and `aethis_refine` accept `claude-sonnet-5-5`, `deepseek-flash`, and the legacy `claude-sonnet-5` the engine resolves. Any model outside that set is rejected locally before a provider call. No catalogued OpenAI/Google/DeepInfra model is exposed.

## 0.24.6 (2026-12-03)

- Use a generic field-key example (`applicant.annual_income`) in `aethis_validate_fields` and `aethis_set_field_spec` parameter descriptions, and tidy source comments and release-dispatch configuration. Wording and maintenance only; no change to tool names, parameters or behaviour.

## 0.24.5 (2026-12-02)

- Changelog wording only. No change to behaviour.

## 0.24.4 (2026-12-02)

- Tool descriptions now use generic examples (a loan-eligibility domain, income and affordability sections) in place of the earlier domain-specific ones, in the parameter hints for domain identifiers, section names and expected sections. Wording only; no change to tool names, parameters or behaviour.
- Tests and docs use the same generic examples, and the staging integration lane picks its showcase ruleset from an exact allowlist of public showcase ruleset slugs.

## 0.24.3 (2026-11-16)

- Test-only. The nightly staging lane now waits out a cold staging start instead of going red without a drift signal: the drift suite's OpenAPI fetch gets three 60-second attempts on the nightly (the PR gate keeps its short budget), its hook timeout rises to match, and the workflow probes staging with retries before the suite so an unreachable engine fails with a clear message. No change to the server or its tools.

## 0.24.2 (2026-11-13)

- Test-only. The scheduled staging integration check now expects the 36 tools the server has registered since 0.24.0. No change to the server or its tools.

## 0.24.1 (2026-11-12)

- Release pipeline only; no change to the server or its tools. The Registry
  publish step now waits until npm serves the new version before it runs. npm
  accepts a publish before it serves it, and the Registry looks the version up
  on npm, so 0.24.0's first Registry publish was refused and had to be re-run.

## 0.24.0 (2026-11-12)

- New authoring tool `aethis_set_bundle_contract`: stores a project's input
  invariants (author-declared consistency rules over a ruleset's inputs, such as
  a renewal date not being before a joined date). Later generations copy them
  into the compiled ruleset; inputs that break one give an `undetermined`
  decision with `undetermined_reason: "input_errors"` and a `field_errors`
  message per field. The tool reports the stored digest; omitting
  `input_invariants` or passing `[]` clears the contract. Obvious shape errors
  are refused locally; everything else is left to the API and its message is
  shown as-is. The tool needs an Aethis API version that supports bundle
  contracts; when the API does not, the tool says so clearly and changes
  nothing. `null` clears the contract like omission or `[]`.
- Test cases accept `expectations.field_errors` (field id to exact message; 1-500
  entries, messages up to 20000 characters), valid only with
  `expected_outcome: "undetermined"` and `contract_version: 1`. Cases that do
  not use it are sent exactly as before.
- Failing test results and `aethis_next_question` now show the `field_errors`
  (and the `input_errors` reason) a decision returned, with neutral wording
  (some inputs were rejected), since the reason also covers wrong-type values.

## 0.23.0 (2026-11-09)

- `aethis_create_ruleset` and `aethis_set_tests` accept an optional
  `retained_passages` list (`[{ id, text }]`, at most 100 passages of at most 2000 characters each): source passages that
  must be retained in the generated rule notes. Matching ignores case,
  whitespace runs and typographic quotes and checks literal retention, not
  meaning. It needs `contract_version: 1`, is verified on readback, and is
  refused before any change if the engine does not advertise it. Omitting it, or
  sending an empty list, changes nothing, including the contract digest.
  Passage text made only of invisible characters is refused locally, before
  any project is created.

## 0.22.1 (2026-10-01)

- `aethis_generate_and_test` and `aethis_refine` accept optional per-run
  `thinking` and `model` controls and forward them to generation. Omission and
  explicit `null` retain engine inheritance. Returned `authoring_config`
  warnings are rendered, including `thinking_budget_ignored`: a DeepSeek
  `enabled:N` request does not claim that N bounds reasoning.

## 0.22.0 (2026-09-29)

- Fail closed on misspelled top-level acceptance arguments to
  `aethis_create_ruleset` and `aethis_set_tests` instead of letting the MCP
  parser discard them before the handler sees them.
- Match the engine's Unicode identifier bounds, accept explicit null test-case
  expectations as no assertion, and upload the same normalized v1 cases used
  for the acceptance digest.
- Reject `__proto__` keys in JSON record maps before the MCP schema parser can
  silently discard them, including binding catalogues and field values.
- **feat: preserve structured authoring acceptance contracts.**
  `aethis_create_ruleset` and `aethis_set_tests` accept the generic
  version-1 contract: per-case review/useful-unknown expectations plus an
  optional review-binding catalogue. Both use the atomic test replacement
  path and require the engine's contract version, catalogue, and canonical
  digest to read back before reporting the project ready for generation.

## 0.21.0 (2026-09-29)

- **feat: transport authoritative field notes.** `aethis_set_field_spec` now
  accepts ordered per-field notes with optional source labels and JSON metadata.
  Omitting notes leaves existing note guidance unchanged; an empty list clears
  it. The client preserves note order and metadata exactly.

## 0.20.0 (2026-09-25)

**Authoring safeguards are now visible in tool output.** Both are warn-only and never block a generation or a publish.

- `aethis_generate_and_test` and `aethis_refine` render the **source questions** authoring raised: places where the source text conflicts with itself or can be read more than one way. Each question shows the quoted clauses with their citation keys, the candidate readings, and the provisional reading the ruleset encodes. `aethis_publish` renders them too.
- `aethis_publish` renders the **source check**: a warning when a cited document is not the text the ruleset was built from (`mismatch`), when a digest is unavailable (`unverifiable`), or when the ruleset predates input recording (`no_authoring_inputs_recorded`).
- Fix: the generate-and-test path kept only the ruleset id and test result from the final generation status, so fields carried there (source questions and the run's question counts) never reached the tool output. They are now preserved.
- All question and check text comes from uploaded sources and model output, so it is returned inside the `<api_response>` untrusted-content fence.
- **Security hardening: the untrusted-content fence is harder to break out of.** It previously neutralised only the exact closing tag `</api_response>`. Now any occurrence of the fence name in returned text is neutralised, whatever surrounds it, so no spacing, case, lookalike bracket or slash, encoding, or forged opener such as `<api_response label="system">` can close the fence or open a new one. Fence labels are restricted to identifier characters, so returned data can no longer reach a fence label's attribute unescaped.
- `aethis_next_question` no longer prints a note's `metadata.type` as bare `[type]` text before the note. That value is returned data, so it now appears only in the note's fence label.

## 0.19.0 (2026-09-24)

**Security: provider credentials leave the process only when the user configured them for Aethis.** Upgrade recommended.

- **Breaking:** an Anthropic key is read from the environment only via the new `AETHIS_ANTHROPIC_KEY_ENV` server setting, in which the user names the variable holding the key. An `anthropic_key_env` value supplied in a tool call is refused unless it equals that configured name, so a host model can no longer opt a user's `ANTHROPIC_API_KEY` (or any other variable) in on its own. The missing-key error now tells the user how to configure a key instead of suggesting an argument for the model to retry with.
- **Breaking:** the retired `openai_key` argument is refused. Previously it was sent in the Anthropic key header.
- Any key value that is not Anthropic-shaped (`sk-ant-…`) is refused locally and never sent.
- Key-shaped text (`sk-ant-…`, `sk-proj-…`, provider-masked echoes) in any upstream response or error is masked before it reaches the MCP client.
- If you previously exported a provider key in your MCP host's environment and used the authoring tools, rotate that key.

## 0.18.0 (2026-09-14)

- Add `aethis_set_tests(project_id, test_cases)` for destructive replacement of one existing project's complete reviewed 1–100-case suite. It verifies the target OpenAPI replacement capability before writing, preserves project sources, fields and guidance, and never creates another project.
- Replacement POSTs are sent once. Interrupted responses report an unknown outcome and require inspection before another approved replacement.
- Preserve immutable publication receipt metadata (`published_version_id`, `content_digest`, and `published_version_label`) in `aethis_publish` output.

## 0.17.5 (2026-09-14)

- Resolve the selected CLI profile’s API key and endpoint together, honoring non-secret `AETHIS_PROFILE` and absolute `XDG_CONFIG_HOME` references. Profile credentials outrank stale legacy keychain entries; flat legacy files remain supported.
- Preserve the default endpoint for standalone environment keys, including when the implicitly active CLI profile is anonymous. Explicit named-profile overrides retain the selected endpoint.
- Refuse invalid selected profiles and unsafe files visibly without logging secrets. Preserve explicit environment overrides and unsigned anonymous setup.
- Keep startup identity paired until restart; late login refuses an endpoint change before sending a request.

## 0.17.4 (2026-09-03)

- **release: verify the Registry's real response envelope.** The official
  Registry successfully published `aethis-mcp@0.17.3` as active/latest, but the
  final workflow incorrectly read search results from `entry.name` and
  `entry.version` instead of `entry.server.name` and `entry.server.version`, so
  it reported a false-red after publication. Verification now uses a tested
  parser with a fixture matching the live Registry response shape.

## 0.17.3 (2026-09-03)

- **release: bind the Registry identity to the case-sensitive GitHub OIDC
  namespace.** Corrects every current MCP release surface from
  `io.github.aethis-ai/aethis-mcp` to `io.github.Aethis-ai/aethis-mcp`, the
  namespace the Registry grants to this repository. A deterministic test now
  pins `package.json`, `server.json`, the generated tool inventory, and release
  verification to that canonical identity. `aethis-mcp@0.17.2` reached npm but
  the Registry rejected its lowercase namespace, so it was not a complete
  dual-registry release.

## 0.17.2 (2026-09-03)

- **release: satisfy the official MCP Registry metadata contract.** Shortens
  the Registry-facing server description to its 100-character limit and adds a
  deterministic test for that constraint. `aethis-mcp@0.17.1` was published
  successfully to npm, but the Registry rejected its overlong description
  during metadata validation, so it was not a complete dual-registry release.

## 0.17.1 (2026-09-03)

- **release: publish the immutable candidate as a local tarball.** The npm
  publish step now prefixes the downloaded `release-artefacts/...` tarball with
  `./`, so npm resolves it as a filesystem package rather than a registry
  package spec. The `v0.17.0` workflow failed before publication; no
  `aethis-mcp@0.17.0` package was published.

## 0.17.0 (2026-09-02)

- **feat: generation status and cancellation.** Adds
  `aethis_generation_status` to inspect a project's current or most recent
  authoring job, and `aethis_cancel_generation` to abandon a target-bound
  observed job (project id plus matching job/confirmation ids) and
  release project ownership. Worker shutdown may be cooperative rather than
  immediate. Status is read-only; cancellation is explicitly annotated as a
  destructive API-key mutation, so MCP hosts can gate it for approval. Matching
  ids prevent retargeting but do not prove human consent; agents must obtain a
  fresh explicit reply before calling. Both
  responses and diagnostics remain fenced as untrusted API data. Status carries
  telemetry availability, server-authoritative worker lifecycle, and retry
  readiness; cancellation preserves the idempotent `cancelled` /
  `already_cancelled` outcome.
- **safer authoring timeout guidance.** A timed-out
  `aethis_generate_and_test` now tells agents to inspect status before retrying
  and to cancel only when the caller asks to stop the run. This release requires
  aethis-core's project status and generation-cancel endpoints to be live.

## 0.16.0 (2026-07-25)

- **security: every tool's server-supplied free text is fenced as untrusted
  data.** JSON-passthrough tools (list/discover/schema/graph/rulebook and
  friends) now wrap their whole response in a single `<api_response>` fence with
  the untrusted preface, so a server- or tenant-authored free-text field (name,
  description, domain, message, …) can no longer smuggle instructions to the
  model via the JSON blob. Prose tools keep their per-field fences. A new
  deterministic serializer-coverage test drives every tool with taint sentinels
  and fails if any free-text leaf is ever emitted outside a fence. Closes the
  untrusted-JSON-passthrough gap (aethis-mcp#45).
- **security: capability annotations + containment.** Every tool now carries MCP
  annotations (`readOnlyHint` / `destructiveHint` / `openWorldHint`) derived from
  a single capability registry, so a host renders correct read/destructive hints
  and can gate approval on the mutating tools. A test enforces that no
  no-API-key (anonymous) tool has any mutation capability, and that the registry
  matches which handlers actually require a key.
- **release: `server.json` is derived from `package.json` and drift-guarded.**
  `server.json` (the official MCP Registry record) now tracks the package version
  source of truth; `npm run check:server-json` (run in the test suite/CI) fails
  on drift. Corrected the stale `server.json` version (0.5.1 → current).
- **release: generated tool inventory.** `tool-inventory.json` is a generated,
  drift-guarded listing of the tool surface, used to verify a fresh install and
  as the source of truth for the published tools reference.
- **release: gated, evidence-producing publish pipeline.** An unprivileged build
  stage produces one immutable tarball with a sha256 digest, a CycloneDX SBOM and
  a candidate manifest; npm and the official MCP Registry are then published via
  separate protected environments (named reviewer), workflow-bound OIDC and no
  stored token. Post-publish verification and a clean-environment fresh install
  must both confirm the exact name/version before a release reports success. See
  [docs/RELEASE.md](docs/RELEASE.md).

## 0.15.1 (2026-07-25)

- **docs: align Simpson paper citations with v3.13** (issue #53). The
  construction-insurance demo now cites the current paper version (v3.13,
  2026) instead of v3.11; removes any presentation of the withdrawn
  GPT-5.4 low-reasoning-effort 7/11 figure as a live result (the v3.8
  withdrawal note remains as historical context); and removes
  configuration-level API detail (parameter names) from the benchmark
  methodology text. All real benchmark numbers are unchanged.

## 0.15.0 (2026-07-21)

- **feat: `aethis_usage` tool.** Reports the caller's rate-limit budget per
  operation class (decide / generate / author / read / keys / admin) over the
  rolling 24h window — used, limit, remaining, reset — from
  `GET /api/v1/public/usage`, so an agent authoring inside Claude Code / Cursor /
  Windsurf can see and report the developer's remaining `generate` budget before a
  429. New `AethisClient.usage()`; tenant-scoped (requires an API key).
- Requires aethis-core with the `/api/v1/public/usage` endpoint live. The public npm release of this version is held until that endpoint is live
  on `api.aethis.ai`.

## 0.14.0 (2026-07-20)

- **Startup update-check nudge.** On startup, the server checks the npm
  registry's `latest` version for `aethis-mcp` and, if a newer release
  exists, writes a one-line notice to its stderr log (visible in your MCP
  host's server logs) pointing at the
  [Releases page](https://github.com/Aethis-ai/aethis-mcp/releases) for
  what's new (aethis-mcp#61). Non-blocking — the check
  runs in the background and never delays server startup — and fail-silent
  on any network error or timeout. Opt out with
  `AETHIS_DISABLE_UPDATE_CHECK=1` (mirrors the same variable in aethis-cli);
  also skipped automatically when `CI` is set.
- **CI: cut a GitHub Release on publish.** `publish.yml` now creates a GitHub
  Release for each published tag, using that version's CHANGELOG section as the
  notes body (idempotent create-or-skip). Introduces the Releases channel on
  this repo — the subscribe-able "watch → releases" channel for the unified
  developer changelog (aethis-mcp#59). CI-only; no runtime
  or package change on its own.

## 0.13.0 (2026-07-19)

Adds the Authoring Coach surface to MCP (aethis-mcp#57) —
skill-building feedback for rule authors, advisory only, never a gate.

**Engine gate:** the `POST /api/v1/public/projects/{id}/review` endpoint and the
ambient `review_hint` fields are produced by aethis-core.
This release must not be published to npm until that endpoint is live on
`api.aethis.ai`; a released client calling a not-yet-deployed route would 404.

- **`aethis_review_project` (new tool).** Reviews an authoring project against
  the deterministic authoring-coach rubric and renders the report: a score,
  per-check evidence across grounding / process / lifecycle, strengths, and the
  single highest-leverage next skill. Advisory only — it never blocks
  publishing. The deterministic layer needs no LLM key; `coach=true` (with an
  Anthropic key, via the usual `anthropic_key_env` / `anthropic_key_keychain` /
  `anthropic_key` forms) adds an opt-in LLM-synthesised coaching narrative on
  top. All server free-text (evidence / strengths / next-skill message /
  coaching) is fenced with `fenceUntrusted` before it reaches the model.
- **Ambient `review_hint` render.** `aethis_generate_and_test`, `aethis_refine`,
  and `aethis_publish` now render a one-line coach hint when the server includes
  one on the response. The hint is computed entirely server-side (by the
  engine); the client only renders it (fenced), never computes it.
- **`X-Aethis-Client: mcp/<version>` on every request.** The client now sends a
  per-surface identifier header so the engine can attribute telemetry (e.g.
  `review_hint`-shown counts) to MCP vs CLI vs SDK.
- **31 tools, up from 30.** `tests/tool-endpoint-map.ts` and the drift suite are
  updated in the same change. Note: the drift suite's live-alignment checks stay
  red against staging until the `/review` endpoint deploys there (expected epic
  ordering); the offline structural checks pass.
- **Tests.** New mocked unit coverage in `tests/client.test.ts` (reviewProject
  request shape, the client-id header) and `tests/server.test.ts`
  (`aethis_review_project` render + fencing, coach key resolution, ambient hint
  render on generate/publish).

## 0.12.0 (2026-07-17)

Propagates the aethis-core 0.37–0.40 authoring batch to the MCP surface
(aethis-mcp#49). Engine gate: live on `api.aethis.ai`
0.45.2, confirmed via the drift suite's live-alignment checks before this
release.

- **`aethis_graph` (new tool).** Fetches the ruleset-map graph — either for a
  single published ruleset (`ruleset_id`, may be public/anonymous for a public
  showcase ruleset) or a composed rulebook (`rulebook_id`, always requires an
  API key) — the same mutual-exclusivity shape as `aethis_decide`. Returns
  `{ruleset_id|rulebook_id, slug, name, graph: {nodes, edges, sections,
  stats}, mermaid}`: each node's `display.sentence`/`display.routes`/
  `display.expr` shows how that branch composes, and `mermaid` is a
  ready-to-render diagram string.
- **`include_graph_overlay` on `aethis_decide` (additive).** Stamp a specific
  decision's per-criterion outcome (`satisfied`/`not_satisfied`/`pending`)
  onto that same graph and return it as `graph_overlay` in the decide
  response — a "you are here" map for those inputs. Off by default; the
  response is unchanged when omitted.
- **`aethis_create_rulebook` / `aethis_update_rulebook` (new tools).** Create
  an empty draft Rulebook (name/domain/slug/description) or update one, both
  accepting `robot_hints` — beat-keyed natural-language guidance for the
  conversational agent (active beats: `general_context`, `preamble`,
  `session_start`, `postamble`, `session_end`, `stuck`; reserved:
  `persona`, `conversational_style`, `section_transition`). An unknown beat is
  rejected client-side before the round-trip, mirroring aethis-cli's
  `_validate_robot_hints` (v0.23.0). Rulebook composition (`outcome_logic`,
  `ruleset_refs`) is a larger surface not covered by these two tools yet.
- **`years_between` in the DSL helper reference (README).** Documents the new
  completed-whole-years, leap-correct date operator (mirrors aethis-core
  `Operator.YEARS_BETWEEN`, commit `3607558`) alongside `days_between` so
  generation can use it for age-from-date-of-birth instead of
  `days_between(...) / 365` (division isn't supported anyway).
- **30 tools, up from 27.** `tests/tool-endpoint-map.ts` and the drift suite
  are updated in the same change; every new operation/field/param is verified
  against the live `api.aethis.ai` OpenAPI document (engine 0.45.2).
- **Tests.** New mocked unit coverage in `tests/client.test.ts` /
  `tests/server.test.ts` for the graph client methods, the create/update
  rulebook client methods, `robot_hints` beat validation (known + unknown +
  reserved), and `include_graph_overlay` pass-through; the nightly staging
  integration lane gains a real `aethis_graph` fetch, a `aethis_decide
  include_graph_overlay` round-trip, and an `aethis_create_rulebook` →
  `aethis_update_rulebook` `robot_hints` round-trip (with best-effort archive
  cleanup of the probe rulebook).

## 0.11.0 (2026-07-15)

Test-infra only — no runtime/behaviour change to the server or its tools.

- **Tool-schema drift suite (`tests/drift.test.ts`).** Guards that the 27
  `server.tool()` input schemas never silently drift from the engine. Reads each
  tool's real zod shape (no vendored schema copy) and compares field names,
  types, and required-ness against the deployed staging OpenAPI document — the
  oracle. An explicit, checked-in `tests/tool-endpoint-map.ts` records the
  tool → operation correspondence and field renames (e.g. `force → force_unsafe`);
  a tool missing from the map, an unknown extra tool, an unclassified input
  field, a mapped operation absent from the engine, or a mapped body field the
  engine no longer has all fail loud. Runs in the PR gate (network-tolerant) and
  nightly (network-required).
- **Staging integration lane (`tests/integration/`, nightly).** Runs the built
  server as a subprocess with a freshly minted staging key and drives it over
  the real MCP protocol: `tools/list` (== 27), a read-only core loop, and
  `aethis_decide` against a public showcase ruleset; a negative path proves an
  invalid key returns a structured error result while the server stays alive.
  Keys are minted via the self-serve path (server-default scopes), named
  `e2e-dx-mcp-*`, and revoked + swept in teardown.
- **`staging-integration.yml`** — nightly + manual, report-only, emits a
  QA-run-shaped run record artifact for downstream ingestion; missing secrets
  or unreachable staging fail red, never skip-green.

## 0.10.1 (2026-07-08)

- **docs: correct stale paper citation in the construction-insurance demo.** The
  demo cited the withdrawn v3.6/v3.7 claim that GPT-5.4 at `reasoning_effort=low`
  scores 7/11 on the exception-chain subset; the paper withdrew that result in
  v3.8 (instrumented replication: 11/11). The demo now attributes 7/11 to
  GPT-5.3 only and pins the paper citation at v3.11. No code changes.

## 0.10.0 (2026-07-04)

Cross-surface review batch (aethis-mcp#50).

- **Surface `next_question.notes` (additive).** `aethis_next_question` now renders
  a **Notes** block after the question when the ruleset author attached notes to
  it (each note carries `note_text`, `source`, and `metadata`). Notes are labelled
  by `metadata.type` (e.g. `why`, `legal_background`) when present, and each
  note's text is wrapped with `fenceUntrusted(...)` since it is author-provided
  server content. Output is unchanged when no notes are present. The tool
  description now mentions the Notes block.
- **Fence `aethis_list_guidance` output.** The `guidance_text` and `source` fields
  returned by the server were interpolated into the tool result unfenced, unlike
  every sibling handler. They are now wrapped with `fenceUntrusted(...)` under the
  `UNTRUSTED_PREFACE` warning (GHSA-ph7q-r9q4-922g hardening).
- **Send a single provider header.** The per-request LLM key was sent under both
  `X-Anthropic-Key` and `X-OpenAI-Key`. It is now sent only as `X-Anthropic-Key`,
  matching how `resolveLlmKey` resolves the key.
- **Correct the stale latency figure.** Two guidance strings claimed decisions are
  `<5ms`; corrected to `<1ms` to match the README and the canonical figure.
- **Docs:** rewrote the `CLAUDE.md` architecture section to the real layout
  (`src/index.ts` + `src/client.ts` + `src/credentials.ts`, tests under `tests/`)
  instead of the non-existent `src/server.ts` + `src/tools/` tree.

## 0.9.0 (2026-05-29)

`aethis_refine` now performs **finding-driven incremental re-authoring**: it
seeds generation from the section's active ruleset and asks the engine for the
**minimal edit** to fix failing test cases while keeping passing tests green,
instead of re-authoring the whole section from scratch. `aethis_generate_and_test`
is unchanged (from-scratch authoring).

Why this matters: fixing one wrong case in a published ruleset previously meant a
full-section regenerate — expensive, and prone to silently regressing carefully
tuned behaviour (e.g. caseworker-review criteria that intentionally yield
`undetermined`). Refine keeps the blast radius to the criteria that actually need
to change; the full-suite gate still guarantees no regression ships.

Requires aethis-core with the `mode` parameter on `/generate` (engine ≥ the
release shipping seed-from-existing refine). Older engines ignore the body and
fall back to from-scratch generation.

- `client.generate()` / `generateAndTest()` accept an optional `mode` and send
  `{mode:"refine"}` on the generation request body.

## 0.8.0 (2026-05-27)

Add the rulebook tier to the MCP read surface. Closes
[aethis-mcp#43](https://github.com/Aethis-ai/aethis-mcp/issues/43) for the
two endpoints the engine exposes today; the public-catalogue equivalent
(`aethis_discover_rulebooks`) is deferred until aethis-core ships a no-auth
rulebooks catalogue endpoint.

Why this matters: until now, an agent connected via MCP could see the parts
(rulesets via `aethis_discover_rulesets` / `aethis_list_rulesets`) and
evaluate the whole (`aethis_decide` with `rulebook_id`), but had no way to
*find* a rulebook or inspect *how* its rulesets compose. Concrete failure
mode from a real 2026-05-27 session: asked whether `aethis/uk-fsm` was
"three rulebooks or one rulebook with three rulesets", the MCP gave no
read path that could answer.

### Added

- `aethis_list_rulebooks` — lists rulebooks in the current tenant
  (auth-required, tenant-scoped). Returns the fields needed to
  distinguish one composed rulebook from N independent rulesets:
  `rulebook_id`, `slug`, `name`, `domain`, `status`, `version`,
  `outcome_logic` (the composition Expr AST), `ruleset_refs`,
  timestamps. Mirrors `aethis_list_rulesets`.
- `aethis_rulebook_schema` — fetches one rulebook's composition,
  bridged rulesets (with names + slugs + ruleset_ids), and aggregated
  input fields. Accepts either a slug (`aethis/uk-fsm`) or an opaque
  `rb_*` id. Mirrors `aethis_schema` but at the rulebook tier.
- `AethisClient.listRulebooks()` / `getRulebookSchema()` — wrap
  `GET /api/v1/public/rulebooks/` and
  `GET /api/v1/public/rulebooks/{slug-or-id}/schema`. The schema helper
  preserves the literal `/` in slugs (so `aethis/uk-fsm` hits the
  engine's `{namespace}/{name}` matcher) and URL-encodes opaque ids.

### Deferred

- `aethis_discover_rulebooks` — the cross-tenant public catalogue
  equivalent of `aethis_discover_rulesets`. The engine's
  `/api/v1/public/rulebooks/` endpoint is tenant-scoped + auth-required
  on prod today; no anonymous catalogue variant exists. Will land
  once aethis-core adds it.

## 0.7.2 (2026-05-26)

- **chore(server): tighten MCP instructions against decision extrapolation.** Adds a "Reporting decisions" section to the server `instructions` block (visible to every client model as part of its system prompt on connect). New rules forbid asserting facts that are not in the tool response, generalising a single-ruleset decision to a composite outcome, naming rulesets/rulebooks not yet observed in the session, and offering follow-up calls against unverified slugs. Triggered by a real user trace where a model summarising a `uk-fsm-child-eligibility` decision closed with an offer to run the broader `aethis/uk-fsm` rulebook "to get the complete household-level decision" — the rulebook exists but currently 422s on prod (empty `ruleset_refs`), so the offer overstated what would actually happen. Advisory, not enforced — but client models reliably honour `instructions` blocks.

## 0.7.1 (2026-05-22)

- **docs(readme): v0.27.0 accuracy pass.** Three fixes for fresh-developer accuracy:
  - Documented `rulebook_id` as an alternative to `ruleset_id` on `aethis_decide` — mutually exclusive; composed-rulebook evaluation always requires an API key.
  - Quickstart example: corrected field name from `species` to `space.crew.species` (the actual field ID in the spacecraft-crew-certification ruleset).
  - Windsurf config path: corrected from `.windsurf/mcp.json` to `~/.codeium/windsurf/mcp_config.json` (canonical path per aethis-cli README).

## 0.7.0 (2026-05-22)

Add rulebook surface to `aethis_decide` — closes the converged-2-term
client-completeness gap for MCP. The tool now accepts either
`ruleset_id` (single ruleset) or `rulebook_id` (composed rulebook),
mutually exclusive. Mirrors `aethis-sdk-python` v0.5.0 and
`aethis-cli` `rulebooks decide`.

### Added

- `aethis_decide` tool accepts `rulebook_id` as an alternative to
  `ruleset_id`. Pass an opaque `rb_<id>` or a slug like
  `aethis/uk-fsm`. Composed-rulebook evaluation is always
  scope-gated by the engine — anonymous callers get HTTP 401.
- `AethisClient.decideRulebook(rulebookId, fieldValues, options?)` —
  parallel to `decide()`; sends `rulebook_id` in the `/decide` payload.

### Changed

- `aethis_decide` description and schema updated to reflect both
  paths. Tool validates that exactly one of `ruleset_id` / `rulebook_id`
  is provided.

### Requires

- aethis-core v0.27.0+ live on the target API for slug-form rulebook
  paths. The `rulebook_id` body field on `/decide` has been supported
  since aethis-core v0.18.x.

## 0.6.0 (2026-05-20)

Add optional `name` parameter to `aethis_publish` tool — lets clients
override the human-readable section name when publishing a ruleset.
Companion to aethis-core v0.18.0's `PublishRequest.name` field.

### Added

- `aethis_publish` tool now accepts an optional `name` parameter. When
  supplied, it overrides the section name stored on the ruleset (default
  is a titlecase of `section_id`, e.g. `"income_check"` →
  `"Income Check"`). Section names are surfaced in rulebook
  responses so end users can see which sections compose a rulebook.
- `AethisClient.publish()` now accepts a third `name?: string` argument
  and includes it in the POST body when set.

### Tests

- `server.test.ts` — two new `aethis_publish` cases: forwarding `name`
  to the client and echoing it in output; confirming `name` is omitted
  when not provided.
- `client.test.ts` — two new `publish()` cases: body contains `name`
  when provided; body is absent when neither `label` nor `name` is set.

## 0.5.1 (2026-05-20)

Surface the human-readable section `name` in `aethis_list_rulesets` and
`aethis_discover_rulesets` tool output. The engine has been returning
`name` on both `RulesetSummary` (public catalogue) and `RulesetListItem`
(project-scoped) responses since aethis-core v0.18.0; the MCP server
already forwarded every API field verbatim via `JSON.stringify`, so the
data was reaching the LLM, but the tool descriptions didn't advertise
the field. The descriptions now mention `name` so models know to read
and surface it to users (e.g. "Income and affordability"
instead of just `b_123…`).

### Changed

- `aethis_list_rulesets` tool description now mentions the
  human-readable `name` field returned alongside ruleset ID, status,
  version, field count, and rule count.
- `aethis_discover_rulesets` tool description now lists `name` in the
  documented response shape.

### Tests

- `aethis_list_rulesets` and `aethis_discover_rulesets` server tests
  assert the `name` field passes through to the LLM-facing JSON output.

## 0.5.0 (2026-05-19)

Security hardening pass. Bundles the v0.5 security review fixes into one
release. Closes #33, #34, #35; addresses GHSA-ph7q-r9q4-922g (disclosed
on publish).

### Security

- **GHSA-ph7q-r9q4-922g** (high) — prompt injection via unsanitised API
  response text in `aethis_explain_failure`. `formatExplainFailure` now
  wraps every API-supplied free-text field (`diagnosis`, `dsl_hint`,
  criterion `title` / `rule_text` / `source_refs`) in an
  `<api_response>` fence and prepends a one-line preface telling the
  model the contents are data, not instructions. Literal closing tags
  inside payloads are neutralised so a payload cannot break out of the
  fence. The same `fenceUntrusted` helper has been applied to other
  free-text API surfaces (`aethis_next_question`,
  `aethis_discover_sections`, `aethis_refine_sections`,
  `aethis_discover_fields`, `formatTestResults`).
- **#33** — `src/credentials.ts` now resolves the credentials file via
  `fs.realpath` and asserts the canonical path sits under `$HOME` (or
  under an absolute `XDG_CONFIG_HOME` the user controls); refuses with
  `UnsafeCredentialsError` otherwise. Permissions check now matches
  `ssh` / `aws-cli` behaviour: any group/other bit set on the
  credentials file → refuse with `Permissions 0NNN ... too open. Run:
  chmod 600 <path>`.
- **#34** — `progress_detail` from the polling API is sanitised before
  it lands on stderr: control characters are stripped (TAB preserved)
  and the body is capped at 120 visible chars + `…`. Full-fidelity
  output is gated behind `AETHIS_MCP_VERBOSE=1`. Prevents the server
  from injecting terminal escape sequences or PII into anything that
  captures the MCP process stderr.

### Changed

- **#35** — Authoring tools now accept safer per-call key forms.
  - New `anthropic_key_env: string` — name of an env var the MCP server
    reads at call time. **Preferred.** The raw value never appears in
    the tool call so it does not land in the MCP host's session
    transcript JSONL.
  - New `anthropic_key_keychain: string` — macOS keychain reference,
    either `service:account` or just `account` (service defaults to
    `aethis-anthropic-key`).
  - Raw `anthropic_key` / `openai_key` arguments remain accepted for
    backwards compatibility but are now marked `[sensitive — do not
    echo or log]` in the schema; deprecated in tool descriptions.
  - `resolveLlmKey` (exported from `src/credentials.ts`) consolidates
    the resolution chain and throws `MissingLlmKeyError` if every form
    is empty.
  - Applies to `aethis_generate_and_test`, `aethis_refine`,
    `aethis_discover_fields`, `aethis_refine_fields`,
    `aethis_discover_sections`, `aethis_refine_sections`.

### Docs

- README: new "Passing your Anthropic key safely" section showing env /
  keychain forms first; raw-key form marked deprecated.
- CLAUDE.md: new gotchas covering safe-key resolution and the
  untrusted-content fencing helper.

## 0.4.4 (2026-05-12)
- docs: surface `aethis-skills` as the optional agent workflow layer on top of MCP.

## 0.4.3 (2026-05-11)
- fix: align `package.json` repository metadata with GitHub provenance so npm Trusted Publishing can verify the package source.

## 0.4.2 (2026-05-11)
- fix: pin `zod` to v3 so the MCP SDK tool registration types match the build-time schema shape; `npm publish` now runs the `prepublishOnly` TypeScript build successfully.

## 0.4.1 (2026-05-10)
- docs: fix stale `bundle`/`bundle_id`/`aethis_create_bundle` terminology in `docs/demo-construction-insurance.md` and `docs/agentic-decision-systems.md` — these files were not caught by the v0.3.0 rename sweep. All references now use `ruleset`/`ruleset_id`/`aethis_create_ruleset`
- chore: bump `server.json` version to 0.4.1 (was lagging behind `package.json`)
- security: regenerate `package-lock.json` — bumps `hono` 4.12.12 → 4.12.18, `fast-uri` 3.1.0 → 3.1.2, `ip-address` 10.1.0 → 10.2.0, `postcss` 8.5.8 → 8.5.14; clears all 6 open Dependabot alerts (closes #19)

## 0.4.0 (2026-05-10)
- feat: new `aethis_discover_rulesets` tool — lists the cross-tenant
  public showcase catalogue (no authentication required). Mirrors the
  no-auth policy of `aethis_decide` / `aethis_schema` /
  `aethis_explain`. Returns slug, ruleset_id, description, field_count,
  rule_count for each entry; the slug or ruleset_id can then be passed
  to the existing decision tools. Distinct from `aethis_list_rulesets`,
  which remains tenant-scoped and authenticated. Tool count: 24 → 25.
- feat: `client.discoverRulesets(limit, offset)` wrapping
  `GET /api/v1/public/rulesets`.
- docs: `aethis-decide` prompt and server-instructions now point at
  `aethis_discover_rulesets` for first-time discovery (no key) before
  falling back to `aethis_list_projects` → `aethis_list_rulesets` for
  authenticated tenant browsing.

## 0.3.5 (2026-05-07)
- docs: surface the test-gate guarantee — `aethis_publish` refuses to publish a ruleset with a failing test, derived from positioning bible §5/§7. Strengthens the existing Note to an Important callout and annotates the publish line in the four-stage workflow
- docs: drop `force=true` mention from troubleshooting — surfacing the override on the public README undermines the "cannot be published with failing tests" guarantee. The API parameter remains in the engine; whether to deprecate it is tracked separately
- docs: fix tool count (25 → 24); tools table sums to 24 (5 + 7 + 8 + 2 + 2). Fixed in README header and in CLAUDE.md

## 0.3.4 (2026-05-07)
- docs: link to docs.aethis.ai/agents/onboarding from Install section

## 0.3.3 (2026-05-06)
- docs: restructure README as dev MCP docs — Install / Quick start / Tools / Setup leads, positioning sections (Problem, Accuracy, When to use this, How it works, Example walkthrough) removed; their content belongs in docs.aethis.ai or the benchmarks repo
- docs: trim narrative paragraphs across Quick start, Conversational eligibility, and Authoring; collapse repeated Tips into terse callouts
- docs: header tagline rewritten to a single factual line; link bar updated to the new structure

## 0.3.2 (2026-05-06)
- docs: normalise tone to documentation register — replace argumentative Proof section with one-liner accuracy claim, neutralise example framing, trim sales-y bullets in When to use this
- docs: add private-beta callout for authoring tools (decision tools remain public, no key required)

## 0.3.1 (2026-05-06)

- docs: align README with positioning bible — promote 225-scenario accuracy framing
- docs: add aethis-bible: markers to derived copy blocks
- docs: fix latency claim to <1ms (was <5ms)
- fix: replace deprecated "rule bundle" terminology with "ruleset"

## 0.3.0 (2026-05-05)

- **Breaking**: renamed the public *bundle* concept to *ruleset* throughout the MCP tool set, to match the `aethis-core 0.10.0` API contract. The compiled rule artefact is now called a **ruleset** in every tool name, parameter, and prose description. Specifically:
  - Tools: `aethis_create_bundle` → `aethis_create_ruleset`, `aethis_list_bundles` → `aethis_list_rulesets`, `aethis_archive_bundle` → `aethis_archive_ruleset`
  - Parameters: every `bundle_id` → `ruleset_id`
  - JSON keys returned to the agent: `bundle_id`/`latest_bundle_id`/`bundle_version`/`deprecated_bundles`/`result_bundle_id`/`bundle_refs` → `ruleset_id` etc.
  - URL paths inside the client: `/bundles/...` → `/rulesets/...`
- This release **requires `aethis-core 0.10.0` or newer.** Older engines respond at the legacy `/bundles/*` paths with `bundle_id` JSON keys; this client expects `/rulesets/*` and will 404. Pin `aethis-mcp@0.2.6` if you need to keep working against an older engine until you can deploy.
- **MCP tool renames are part of the public LLM-facing contract.** Coding agents that have learnt the old tool names (`aethis_list_bundles` etc.) from training data will get "no such tool" errors and need to retry against the new names. Tool descriptions explicitly call out the new naming so the LLM picks it up on first read.

## 0.2.6 (2026-05-03)

- Docs: replaced two stale `aethis.ai/sign-up` request-access pointers in the README authoring section with `aethis.ai/developer-access`. After the Clerk cutover, `/sign-up` serves the Clerk SignUp form for invitees rather than the Notion request-access form. No code or behaviour changes.

## 0.2.5 (2026-05-01)

- Docs: README Quick start now leads with `aethis mcp install --target all` (via [aethis-cli](https://github.com/Aethis-ai/aethis-cli) v0.5.0+). The manual `claude mcp add` and per-client JSON tabs are demoted to "Manual install" beneath. Setup section gains a **Keys & security** subsection covering `AETHIS_API_KEY` vs `ANTHROPIC_API_KEY` placement (MCP client config, not shell), rotation workflow (`aethis account generate` + `aethis account revoke`), and multi-machine guidance.
- Discoverability: `package.json` `keywords` extended with `regulation`, `policy`, `eligibility-check`, `deterministic-decision` — matches the highest-intent search terms used by developers in regulated domains. Existing keywords retained.
- CLAUDE.md updated to note the `aethis mcp install` install path so future contributors don't re-document the manual JSON as primary.

No code or behaviour changes.

## 0.2.4 (2026-04-28)

First version published to npm since 0.2.2. The `v0.2.3` tag exists in git but predates the publish workflow — it never reached npm. This release rulesets all work since 0.2.2.

### Registry

- **MCP Registry submission ready.** Added `mcpName: io.github.aethis-ai/aethis-mcp` to `package.json` and a top-level `server.json` declaring the npm package, transport, and environment variables. Submit via `mcp-publisher` after `npm publish`.

### Breaking Changes

- **`openai_key` parameter renamed to `anthropic_key`** on `aethis_generate`, `aethis_generate_and_test`, and `aethis_refine`. The old parameter name is still accepted for backwards compatibility but will be removed in a future release.

### Improvements

- **Better error messages on generation failure.** Failed jobs now surface classified error details (invalid key, rate limit, connection failure) instead of "unknown error".
- Sends both `X-Anthropic-Key` and `X-OpenAI-Key` headers for backwards compatibility with older API versions.
- **`aethis_explain_failure` clarification.** Tool docs now note that `ruleset_id` must be the concrete ID from a `/decide` envelope; slugs are not yet resolved on this endpoint.

### Docs

- **Proof section updated to cite the Simpson et al. 2026 benchmark paper.** Replaced the pre-paper 11-scenario table (GPT-5.4-mini 82%, GPT-5.3 27%) with paper-backed figures from Table 8b of the published benchmark. Removed the 27% GPT-5.3 claim — the paper identifies that figure as a harness-configuration bug; the corrected value is 63.6%.
- **Proof section: add §6.10 LegalBench external-validation paragraph.** v3.8 of the paper adds external validation across 9 LegalBench tasks (949 held-out cases). Combined paired-binomial McNemar's: *p* < 0.001 vs Sonnet 4.6, *p* = 0.003 vs Opus 4.7, *p* < 0.001 vs GPT-5.4. Linked to the public LegalBench harness at `confidently-wrong-benchmark/legalbench/`.
- **Proof section: replaced 11-scenario subset table with v3.8 adversarial extension (§6.4.1).** The v3.7 11-scenario exception-chain table no longer differentiates current frontier models from the engine (GPT-5.4 default and low both 11/11, Opus 4.7 11/11). The Proof section now leads with the v3.8 adversarial extension (20 newly-authored scenarios; engine 20/20; Opus 4.7 18/20; GPT-5.4 default 19/20 with 0 reasoning tokens; Sonnet 4.6 19/20) and the shifting-ground argument from paper §6.5 Finding 6.
- **Use `aethis/construction-all-risks` slug in CAR proof example** for stable URL across ruleset regenerations.
- **Invite-only beta messaging** replaces "rolling out now" framing throughout README — explicit approval-gated framing aligned with current onboarding.
- **`docs.aethis.ai` badge** added to README.

### Internal

- Added `.github/workflows/publish.yml` (provenance via OIDC + `NPM_TOKEN`) so future tag pushes auto-publish.
- Added Claude PR review workflow (dry-run mode).
- Added internal `CLAUDE.md` for agent onboarding.

## 0.2.2 (2026-04-14)

### New Tools

- **`aethis_add_domain_guidance`** — Add cross-section guidance hints at domain level (e.g. `loan_eligibility`). Applies automatically to all projects in the domain during generation.
- **`aethis_list_domain_guidance`** — List all active domain-level guidance hints.
- **`aethis_list_guidance`** — List all guidance hints accumulated for a project. Use before adding new guidance to avoid duplicates.
- **`aethis_explain_failure`** — Diagnose a failing test case. Returns criterion statuses with DSL metadata and a targeted fix hint.

### Improvements

- **`aethis_add_guidance` now accepts `process_type`** (`"rule_generation"` | `"field_extraction"`). Use `field_extraction` for field design principles (solicitor navigation, raw-facts principle). Defaults to `"rule_generation"`.
- **`aethis_add_domain_guidance` accepts `notes`** — SME commentary or legislation provenance stored on the hint. Never sent to the LLM.
- Two-level hint retrieval: generation now fetches domain-level hints (cross-section) alongside project-level hints in a single pass.

## 0.2.1 (2026-04-09)

### New Tools

- **`aethis_discover_fields`** — Discover input fields from source text. Returns field names, types, and completeness assessment. Call before writing test cases.
- **`aethis_refine_fields`** — Iterate on field discovery with targeted feedback.

### Improvements

- Added `aethis-author` and `aethis-decide` MCP prompts for compatible clients (Claude Desktop, Cursor, VS Code Copilot).

## 0.1.0 (2026-04-05)

Initial release.

### Features

- **Decision tools**: `aethis_schema`, `aethis_decide`, `aethis_next_question`, `aethis_explain`
- **Discovery tools**: `aethis_list_projects`
- **Authoring tools** (TDD workflow): `aethis_create_ruleset`, `aethis_generate_and_test`, `aethis_add_guidance`, `aethis_refine`, `aethis_publish`, `aethis_archive_project`, `aethis_archive_ruleset`
- HTTPS enforcement for remote hosts
- Exponential backoff with retry on 429/502/503/504
- Works with Claude Desktop, Claude Code, Cursor, and Windsurf

> Note: v0.1.0 used `aethis_create_ruleset` (renamed to `aethis_create_ruleset`) and `aethis_project_status` (replaced by `aethis_list_projects`). These tools were removed in v0.2.x.
