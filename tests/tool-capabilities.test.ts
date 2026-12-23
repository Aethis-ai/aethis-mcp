/**
 * Capability containment + annotation parity (aethis-mcp#45).
 *
 * The TOOL_CAPABILITIES registry in src/index.ts is the single source of truth
 * for each tool's auth profile and whether it mutates server state. This suite
 * makes that registry load-bearing rather than decorative:
 *
 *  1. Containment: no `auth: "anonymous"` tool is `mutating`. Anonymous
 *     (no-API-key) callers therefore have a strictly read-only capability
 *     surface — no registered mutation capability is reachable without a key.
 *  2. Auth parity: the `auth` classification matches which handlers actually
 *     call `requireAuth` in the source (found by static scan), so the registry
 *     cannot drift from the code that enforces it.
 *  3. Annotation parity: every registered MCP tool carries the annotations
 *     derived from its capability profile (readOnlyHint / destructiveHint /
 *     openWorldHint), so a host renders correct destructive/read hints and can
 *     gate approval on the mutating tools.
 *  4. Mutation parity: `mutating` matches the HTTP verbs the handler sends.
 *  5. Registry completeness: every registered tool and every handler has a
 *     capability entry; the one handler that is deliberately NOT registered
 *     (aethis_source) is accounted for.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";

import {
  createToolHandlers,
  registerTools,
  TOOL_CAPABILITIES,
  toolAnnotations,
} from "../src/index.js";
import type { AethisClient } from "../src/client.js";

const SRC = readFileSync(fileURLToPath(new URL("../src/index.ts", import.meta.url)), "utf8");
const CLIENT_SRC = readFileSync(fileURLToPath(new URL("../src/client.ts", import.meta.url)), "utf8");

/** Handlers deliberately not exposed as MCP tools (callable, but unregistered). */
const UNREGISTERED = new Set(["aethis_source"]);

/** Static scan: which handlers call requireAuth in their body. */
function handlersCallingRequireAuth(): Set<string> {
  const out = new Set<string>();
  // Slice each handler body from `async aethis_X(` to the next `async aethis_`.
  const re = /async (aethis_[a-z_]+)\s*\(/g;
  const starts: Array<{ name: string; index: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(SRC)) !== null) starts.push({ name: m[1], index: m.index });
  for (let i = 0; i < starts.length; i++) {
    const body = SRC.slice(starts[i].index, starts[i + 1]?.index ?? SRC.length);
    if (body.includes("requireAuth(")) out.add(starts[i].name);
  }
  return out;
}

/** Slice each handler's source body: name -> body text. */
function handlerBodies(): Map<string, string> {
  const out = new Map<string, string>();
  const re = /async (aethis_[a-z_]+)\s*\(/g;
  const starts: Array<{ name: string; index: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(SRC)) !== null) starts.push({ name: m[1], index: m.index });
  for (let i = 0; i < starts.length; i++) {
    out.set(starts[i].name, SRC.slice(starts[i].index, starts[i + 1]?.index ?? SRC.length));
  }
  return out;
}

/**
 * Client methods that send a non-GET request but change nothing and spend no
 * provider key: the request body only carries inputs too large for a URL.
 * Anything not listed here is treated as a write, so a new POST method fails
 * the parity test until its tool is labelled or it is added here with a reason.
 */
const READ_ONLY_NON_GET: Record<string, string> = {
  decide: "evaluates the supplied values",
  decideRulebook: "evaluates the supplied values",
  explainFailure: "evaluates the supplied values",
  validateSections: "compares two lists held in the request",
  validateFields: "compares the request with stored fields; read scope",
};

/**
 * What each writing client method does to content that is already stored.
 * "replaces" = it overwrites, retires or removes something; the tool must send
 * destructiveHint: true. "adds" = earlier content stays. A writing method in
 * neither list fails the test, so a new one has to be reviewed.
 */
const REPLACES_STORED: Record<string, string> = {
  archiveProject: "retires the project",
  archiveRuleset: "retires the ruleset",
  cancelGeneration: "abandons the running job",
  publish: "retires the previously active version",
  replaceTests: "overwrites the stored test suite",
  setBundleContract: "overwrites or clears the stored contract",
  setFieldSpec: "overwrites or clears the stored field spec",
  updateRulebook: "overwrites the stored name, slug, description or hints",
};
const ADDS_ONLY: Record<string, string> = {
  addDomainGuidance: "adds a hint",
  addGuidance: "adds a hint",
  addTests: "called only on a project created in the same call",
  createProject: "creates a project",
  createRulebook: "creates a rulebook",
  discoverFields: "keeps stored fields and appends new ones",
  discoverSections: "returns sections; spends the provider key",
  generateAndTest: "stores a new draft ruleset; earlier rulesets stay",
  reviewProject: "records a review",
  runTests: "records a test run",
  uploadSourceText: "adds a source document",
};
/** Tools whose replacing call only ever touches a project they created in the same call. */
const TARGETS_OWN_NEW_PROJECT = new Set(["aethis_create_ruleset"]);

/** Client method name -> HTTP verbs it sends, following calls to other client methods. */
function clientVerbs(): Map<string, Set<string>> {
  const starts = [...CLIENT_SRC.matchAll(/^  (?:private\s+)?async\s+([a-zA-Z_]+)\s*\(/gm)]
    .map((mm) => ({ name: mm[1], index: mm.index }));
  const bodies = new Map(starts.map((s, i) =>
    [s.name, CLIENT_SRC.slice(s.index, starts[i + 1]?.index ?? CLIENT_SRC.length)] as const));
  const resolve = (name: string, seen: Set<string>): Set<string> => {
    const verbs = new Set<string>();
    if (seen.has(name)) return verbs;
    seen.add(name);
    const body = bodies.get(name) ?? "";
    for (const mm of body.matchAll(/this\.request\(\s*"([A-Z]+)"/g)) verbs.add(mm[1]);
    for (const mm of body.matchAll(/this\.([a-zA-Z_]+)\s*\(/g)) {
      if (mm[1] !== "request" && bodies.has(mm[1])) for (const v of resolve(mm[1], seen)) verbs.add(v);
    }
    return verbs;
  };
  return new Map([...bodies.keys()].map((n) => [n, resolve(n, new Set())]));
}

/** Client methods that write or spend: any non-GET request not listed as read-only. */
function clientWritingMethods(verbs: Map<string, Set<string>>): Set<string> {
  return new Set([...verbs]
    .filter(([name, v]) => [...v].some((verb) => verb !== "GET") && !(name in READ_ONLY_NON_GET))
    .map(([name]) => name));
}

/** Capture name -> annotations for every registered tool. */
function capturedAnnotations(): Record<string, Record<string, unknown>> {
  const handlers = createToolHandlers({} as unknown as AethisClient);
  const annotations: Record<string, Record<string, unknown>> = {};
  const isAnnotations = (a: unknown): a is Record<string, unknown> =>
    !!a && typeof a === "object" && "readOnlyHint" in (a as object);
  const fakeServer = {
    tool: (name: string, _description: string, ...rest: unknown[]) => {
      const ann = rest.find(isAnnotations);
      if (ann) annotations[name] = ann;
    },
    registerTool: (name: string, config: { annotations?: Record<string, unknown> }) => {
      if (config.annotations) annotations[name] = config.annotations;
    },
    prompt: () => {},
  } as unknown as Parameters<typeof registerTools>[0];
  registerTools(fakeServer, handlers);
  return annotations;
}

const REQUIRE_AUTH = handlersCallingRequireAuth();
const ANNOTATIONS = capturedAnnotations();
const ALL_HANDLER_NAMES = Object.keys(createToolHandlers({} as unknown as AethisClient));

describe("capability registry completeness", () => {
  it("every handler has a capability entry, and every entry is a real handler", () => {
    const capKeys = new Set(Object.keys(TOOL_CAPABILITIES));
    const handlerNames = new Set(ALL_HANDLER_NAMES);
    const missing = [...handlerNames].filter((n) => !capKeys.has(n));
    const extra = [...capKeys].filter((n) => !handlerNames.has(n));
    expect(missing, `handlers with no capability entry: ${missing.join(", ")}`).toEqual([]);
    expect(extra, `capability entries with no handler: ${extra.join(", ")}`).toEqual([]);
  });
});

describe("containment: anonymous tools are read-only", () => {
  it("no anonymous tool is mutating", () => {
    const offenders = Object.entries(TOOL_CAPABILITIES)
      .filter(([, c]) => c.auth === "anonymous" && c.mutating)
      .map(([n]) => n);
    expect(offenders, `anonymous tools with mutation capability: ${offenders.join(", ")}`).toEqual([]);
  });

  it("no anonymous tool is destructive", () => {
    const offenders = Object.entries(TOOL_CAPABILITIES)
      .filter(([, c]) => c.auth === "anonymous" && c.destructive)
      .map(([n]) => n);
    expect(offenders).toEqual([]);
  });
});

describe("auth parity: registry vs requireAuth in source", () => {
  it("auth==='api_key' iff the handler calls requireAuth", () => {
    const problems: string[] = [];
    for (const [name, cap] of Object.entries(TOOL_CAPABILITIES)) {
      const guarded = REQUIRE_AUTH.has(name);
      if (cap.auth === "api_key" && !guarded) {
        problems.push(`${name}: registry says api_key but handler does not call requireAuth`);
      }
      // A purely-anonymous tool must not guard. A hybrid (anonymous + a
      // conditional key-guarded path, e.g. aethis_graph) legitimately does.
      if (cap.auth === "anonymous" && !cap.hybrid && guarded) {
        problems.push(`${name}: registry says anonymous but handler calls requireAuth`);
      }
      if (cap.hybrid && !guarded) {
        problems.push(`${name}: registry says hybrid but handler has no requireAuth path`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});

describe("annotation parity: registered tools carry derived annotations", () => {
  it("every registered tool has annotations", () => {
    const registerable = Object.keys(TOOL_CAPABILITIES).filter((n) => !UNREGISTERED.has(n));
    const annotated = new Set(Object.keys(ANNOTATIONS));
    const missing = registerable.filter((n) => !annotated.has(n));
    expect(missing, `registered tools missing annotations: ${missing.join(", ")}`).toEqual([]);
    // aethis_source must NOT be registered.
    expect(annotated.has("aethis_source")).toBe(false);
  });

  it("each tool's annotations equal toolAnnotations(name)", () => {
    for (const [name, ann] of Object.entries(ANNOTATIONS)) {
      expect(ann, `annotations mismatch for ${name}`).toEqual(toolAnnotations(name));
    }
  });

  it("readOnlyHint is the negation of mutating; destructiveHint only on destructive mutations", () => {
    for (const [name, cap] of Object.entries(TOOL_CAPABILITIES)) {
      if (UNREGISTERED.has(name)) continue;
      const ann = toolAnnotations(name);
      expect(ann.readOnlyHint, `${name} readOnlyHint`).toBe(!cap.mutating);
      expect(ann.destructiveHint, `${name} destructiveHint`).toBe(cap.mutating ? cap.destructive === true : false);
      expect(ann.openWorldHint, `${name} openWorldHint`).toBe(true);
    }
  });
});

describe("mutation parity: mutating flag vs actual client calls", () => {
  // Cross-checks the hand-declared `mutating` flag against the HTTP verb each
  // handler's client calls send, not the method's name: `discoverFields` writes
  // and spends the user's key, and a name pattern missed it (#70).
  //
  // What this establishes: a tool labelled read-only sends only GETs or requests
  // reviewed in READ_ONLY_NON_GET, and never forwards a provider key. It reads
  // source text, so it does not see what the API does with a request; a GET that
  // wrote server-side, or a wrong entry in the list, would pass.
  const BODIES = handlerBodies();
  const VERBS = clientVerbs();
  const WRITERS = clientWritingMethods(VERBS);
  const clientCalls = (name: string): string[] =>
    [...(BODIES.get(name) ?? "").matchAll(/\bclient\s*\.([a-zA-Z_]+)\s*\(/g)].map((mm) => mm[1]);

  it("derives the HTTP verbs of every client method a handler calls", () => {
    const unresolved = Object.keys(TOOL_CAPABILITIES)
      .flatMap((n) => clientCalls(n).filter((m) => !VERBS.get(m)?.size).map((m) => `${n}: client.${m}()`));
    expect(unresolved, `no HTTP verb found for ${unresolved.join(", ")}`).toEqual([]);
    for (const m of ["publish", "createProject", "archiveRuleset", "generateAndTest", "discoverFields"]) {
      expect(WRITERS, `expected ${m} to count as a write`).toContain(m);
    }
  });

  it("the read-only list names only client methods that send a non-GET request", () => {
    const stale = Object.keys(READ_ONLY_NON_GET)
      .filter((m) => ![...(VERBS.get(m) ?? [])].some((v) => v !== "GET"));
    expect(stale, `stale entries: ${stale.join(", ")}`).toEqual([]);
  });

  it("a tool is mutating if and only if it calls a writing client method", () => {
    const problems: string[] = [];
    for (const [name, cap] of Object.entries(TOOL_CAPABILITIES)) {
      const writes = clientCalls(name).filter((m) => WRITERS.has(m));
      if (!cap.mutating && writes.length) problems.push(`${name} is mutating:false but calls client.${writes.join("(), client.")}()`);
      if (cap.mutating && !writes.length) problems.push(`${name} is mutating:true but calls no writing client method`);
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });

  it("no mutating:false tool forwards the user's provider key", () => {
    const offenders = Object.entries(TOOL_CAPABILITIES)
      .filter(([n, c]) => !c.mutating && /\bresolve(LlmKey|GenerationCredential)\s*\(/.test(BODIES.get(n) ?? ""))
      .map(([n]) => n);
    expect(offenders, `read-only tools that spend a provider key: ${offenders.join(", ")}`).toEqual([]);
  });

  it("every writing client method a tool calls is reviewed as replacing or adding", () => {
    const called = new Set(Object.keys(TOOL_CAPABILITIES).flatMap(clientCalls).filter((m) => WRITERS.has(m)));
    const reviewed = [...Object.keys(REPLACES_STORED), ...Object.keys(ADDS_ONLY)];
    expect([...reviewed].sort(), "the two lists must cover exactly the writing methods, once each").toEqual([...called].sort());
  });

  it("a tool excused as writing to its own new project creates one and accepts no project_id", () => {
    for (const name of TARGETS_OWN_NEW_PROJECT) {
      expect(clientCalls(name), name).toContain("createProject");
      expect(BODIES.get(name), name).not.toContain("args.project_id");
    }
  });

  it("a tool sends destructiveHint: true if and only if it replaces or removes stored content", () => {
    const problems: string[] = [];
    for (const name of Object.keys(TOOL_CAPABILITIES)) {
      const replaces = TARGETS_OWN_NEW_PROJECT.has(name)
        ? [] : clientCalls(name).filter((m) => m in REPLACES_STORED);
      const hint = toolAnnotations(name).destructiveHint;
      if (hint !== replaces.length > 0) {
        problems.push(`${name}: destructiveHint is ${hint}, but it calls [${replaces.map((m) => `${m}: ${REPLACES_STORED[m]}`).join("; ")}]`);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
});
