import { describe, it, expect, vi, beforeEach } from "vitest";
import { AethisClient, AethisAPIError, sanitizeProgressDetail } from "../src/client.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Minimal mock Response. */
function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

function errorResponse(status: number, detail: string, headers: Record<string, string> = {}): Response {
  const body = { detail };
  return {
    ok: false,
    status,
    headers: new Headers(headers),
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

// ---------------------------------------------------------------------------
// Construction / validation
// ---------------------------------------------------------------------------

describe("AethisClient construction", () => {
  it("accepts empty API key for public endpoints", () => {
    expect(() => new AethisClient("", "https://api.aethis.ai")).not.toThrow();
  });

  it("reports hasApiKey correctly", () => {
    const noKey = new AethisClient("", "https://api.aethis.ai");
    expect(noKey.hasApiKey).toBe(false);

    const withKey = new AethisClient("ak_test", "https://api.aethis.ai");
    expect(withKey.hasApiKey).toBe(true);
  });

  it("allows setting API key after construction", () => {
    const client = new AethisClient("", "https://api.aethis.ai");
    expect(client.hasApiKey).toBe(false);
    client.setApiKey("ak_test");
    expect(client.hasApiKey).toBe(true);
  });

  it("throws if remote URL uses HTTP", () => {
    expect(() => new AethisClient("ak_test", "http://evil.example.com")).toThrow(AethisAPIError);
    expect(() => new AethisClient("ak_test", "http://evil.example.com")).toThrow(/HTTPS/i);
  });

  it("allows HTTP for localhost", () => {
    expect(() => new AethisClient("ak_test", "http://localhost:8000")).not.toThrow();
    expect(() => new AethisClient("ak_test", "http://127.0.0.1:8000")).not.toThrow();
  });

  it("allows HTTPS for remote hosts", () => {
    expect(() => new AethisClient("ak_test", "https://api.aethis.ai")).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Request / response handling
// ---------------------------------------------------------------------------

describe("AethisClient requests", () => {
  let client: AethisClient;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchSpy = vi.fn();
    client = new AethisClient("ak_test", "https://api.aethis.ai", { fetchFn: fetchSpy, retryDelayMs: 0 });
  });

  it("sends X-API-Key header when key is set", async () => {
    fetchSpy.mockResolvedValueOnce(jsonResponse({ result: true }));
    await client.listProjects();
    const [, init] = fetchSpy.mock.calls[0];
    expect(init.headers["X-API-Key"]).toBe("ak_test");
  });

  it("sends X-Aethis-Client: mcp/<version> on every request", async () => {
    fetchSpy.mockResolvedValueOnce(jsonResponse({ result: true }));
    await client.listProjects();
    const [, init] = fetchSpy.mock.calls[0];
    expect(init.headers["X-Aethis-Client"]).toMatch(/^mcp\/\d+\.\d+\.\d+/);
  });

  it("sends X-Aethis-Client even for anonymous (no API key) calls", async () => {
    const noKeyClient = new AethisClient("", "https://api.aethis.ai", { fetchFn: fetchSpy, retryDelayMs: 0 });
    fetchSpy.mockResolvedValueOnce(jsonResponse({ outcome: "eligible" }));
    await noKeyClient.decide("b_123", {});
    const [, init] = fetchSpy.mock.calls[0];
    expect(init.headers["X-Aethis-Client"]).toMatch(/^mcp\//);
    expect(init.headers["X-API-Key"]).toBeUndefined();
  });

  it("omits X-API-Key header when key is empty", async () => {
    const noKeyClient = new AethisClient("", "https://api.aethis.ai", { fetchFn: fetchSpy, retryDelayMs: 0 });
    fetchSpy.mockResolvedValueOnce(jsonResponse({ rulesets: [] }));
    await noKeyClient.decide("b_123", {});
    const [, init] = fetchSpy.mock.calls[0];
    expect(init.headers["X-API-Key"]).toBeUndefined();
  });

  it("sends the per-request LLM key only as X-Anthropic-Key, never X-OpenAI-Key", async () => {
    fetchSpy.mockResolvedValueOnce(jsonResponse({ job_id: "j_1" }));
    await client.generate("p_1", "sk-ant-secret");
    const [, init] = fetchSpy.mock.calls[0];
    expect(init.headers["X-Anthropic-Key"]).toBe("sk-ant-secret");
    expect(init.headers["X-OpenAI-Key"]).toBeUndefined();
  });

  it("omits the Anthropic header entirely when no LLM key is passed", async () => {
    fetchSpy.mockResolvedValueOnce(jsonResponse({ job_id: "j_1" }));
    await client.generate("p_1");
    const [, init] = fetchSpy.mock.calls[0];
    expect(init.headers["X-Anthropic-Key"]).toBeUndefined();
    expect(init.headers["X-OpenAI-Key"]).toBeUndefined();
  });

  it("returns parsed JSON on success", async () => {
    const data = { ruleset_id: "b_123", fields: [] };
    fetchSpy.mockResolvedValueOnce(jsonResponse(data));
    const result = await client.getSchema("b_123");
    expect(result).toEqual(data);
  });

  it("sends field notes unchanged and does not add omitted note properties", async () => {
    fetchSpy.mockResolvedValueOnce(jsonResponse({}));
    const notes = [
      {
        note_text: "Check the supporting record first.",
        source: "reviewer",
        metadata: {
          rank: 2,
          nested: { values: [null, { key: "value" }] },
        },
      },
      { note_text: "Keep this instruction in order." },
    ];

    await client.setFieldSpec("p_1", [
      { key: "applicant.status", sort: "Enum", enum_values: ["new"], notes },
      { key: "applicant.age", sort: "Int" },
    ]);

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/projects/p_1/fields/spec");
    expect(JSON.parse(init.body)).toEqual({
      expected_fields: [
        { key: "applicant.status", sort: "Enum", enum_values: ["new"], notes },
        { key: "applicant.age", sort: "Int" },
      ],
    });
  });

  it("returns empty object on 204 No Content", async () => {
    const resp = {
      ok: true,
      status: 204,
      headers: new Headers(),
      json: async () => { throw new Error("no body"); },
      text: async () => "",
    } as unknown as Response;
    fetchSpy.mockResolvedValueOnce(resp);
    const result = await client.listProjects();
    expect(result).toEqual({});
  });

  it("throws AethisAPIError on 4xx with detail", async () => {
    fetchSpy.mockResolvedValueOnce(errorResponse(422, "Missing required field: age"));
    await expect(client.decide("b_123", {})).rejects.toThrow(AethisAPIError);
    await fetchSpy.mockResolvedValueOnce(errorResponse(422, "Missing required field: age"));
    try {
      await client.decide("b_123", {});
    } catch (e) {
      expect((e as AethisAPIError).statusCode).toBe(422);
      expect((e as AethisAPIError).detail).toBe("Missing required field: age");
    }
  });

  it("throws AethisAPIError on 5xx", async () => {
    fetchSpy.mockResolvedValueOnce(errorResponse(500, "Internal server error"));
    await expect(client.getSchema("b_123")).rejects.toThrow(AethisAPIError);
  });

  it("parses structured authz deny payloads", async () => {
    const payload = {
      detail: {
        reason_code: "denied_missing_permission",
        action: "project.write",
        missing_permissions: ["projects:write"],
        message: "Forbidden",
      },
    };
    const resp = {
      ok: false,
      status: 403,
      headers: new Headers(),
      json: async () => payload,
      text: async () => JSON.stringify(payload),
    } as unknown as Response;
    fetchSpy.mockResolvedValueOnce(resp).mockResolvedValueOnce(resp);

    await expect(client.getStatus("p_1")).rejects.toThrow(AethisAPIError);
    try {
      await client.getStatus("p_1");
    } catch (e) {
      const err = e as AethisAPIError;
      expect(err.statusCode).toBe(403);
      expect(err.reasonCode).toBe("denied_missing_permission");
      expect(err.action).toBe("project.write");
      expect(err.missingPermissions).toEqual(["projects:write"]);
      expect(err.detail).toContain("reason=denied_missing_permission");
    }
  });
});

// ---------------------------------------------------------------------------
// Retry logic
// ---------------------------------------------------------------------------

describe("AethisClient retry", () => {
  let client: AethisClient;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchSpy = vi.fn();
    client = new AethisClient("ak_test", "https://api.aethis.ai", { fetchFn: fetchSpy, retryDelayMs: 0 });
  });

  it("retries on 429 and succeeds", async () => {
    fetchSpy
      .mockResolvedValueOnce(errorResponse(429, "Rate limited", { "Retry-After": "1" }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));

    const result = await client.listProjects();
    expect(result).toEqual({ ok: true });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("retries on 503 and succeeds", async () => {
    fetchSpy
      .mockResolvedValueOnce(errorResponse(503, "Service unavailable"))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));

    const result = await client.listProjects();
    expect(result).toEqual({ ok: true });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("retries on network error and succeeds", async () => {
    fetchSpy
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));

    const result = await client.listProjects();
    expect(result).toEqual({ ok: true });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("gives up after max retries", async () => {
    fetchSpy.mockResolvedValue(errorResponse(503, "Service unavailable"));

    await expect(client.listProjects()).rejects.toThrow(AethisAPIError);
    expect(fetchSpy.mock.calls.length).toBe(4); // 1 initial + 3 retries
  });

  it("does not retry on 400/404/422", async () => {
    fetchSpy.mockResolvedValueOnce(errorResponse(404, "Not found"));
    await expect(client.getSchema("bad")).rejects.toThrow(AethisAPIError);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// API methods send correct requests
// ---------------------------------------------------------------------------

describe("AethisClient API methods", () => {
  let client: AethisClient;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchSpy = vi.fn().mockResolvedValue(jsonResponse({ ok: true }));
    client = new AethisClient("ak_test", "https://api.aethis.ai", { fetchFn: fetchSpy, retryDelayMs: 0 });
  });

  it("decide() posts to /api/v1/public/decide", async () => {
    await client.decide("b_123", { age: 30 });
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/decide");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ ruleset_id: "b_123", field_values: { age: 30 } });
  });

  it("decide() passes include_trace and include_explanation", async () => {
    await client.decide("b_123", { age: 30 }, { includeTrace: true, includeExplanation: true });
    const [, init] = fetchSpy.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.include_trace).toBe(true);
    expect(body.include_explanation).toBe(true);
  });

  it("decide() omits trace/explanation flags when not set", async () => {
    await client.decide("b_123", { age: 30 });
    const [, init] = fetchSpy.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.include_trace).toBeUndefined();
    expect(body.include_explanation).toBeUndefined();
  });

  it("getSchema() gets /api/v1/public/rulesets/:id/schema", async () => {
    await client.getSchema("b_123");
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/rulesets/b_123/schema");
    expect(init.method).toBe("GET");
  });

  it("explain() gets /api/v1/public/rulesets/:id/explain", async () => {
    await client.explain("b_123");
    const [url] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/rulesets/b_123/explain");
  });

  it("archiveRuleset() posts to /api/v1/public/rulesets/:id/archive", async () => {
    await client.archiveRuleset("b_123");
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/rulesets/b_123/archive");
    expect(init.method).toBe("POST");
  });

  it("listProjects() gets /api/v1/public/projects/", async () => {
    await client.listProjects();
    const [url] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/projects/");
  });

  it("getStatus() gets /api/v1/public/projects/:id/status", async () => {
    await client.getStatus("p_1");
    const [url] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/projects/p_1/status");
  });

  it("cancelGeneration() posts to /api/v1/public/projects/:id/generate/cancel", async () => {
    await client.cancelGeneration("p_1", "j_1");
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/projects/p_1/generate/cancel?job_id=j_1");
    expect(init.method).toBe("POST");
  });

  it("generate() posts to /api/v1/public/projects/:id/generate", async () => {
    await client.generate("p_1");
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/projects/p_1/generate");
    expect(init.method).toBe("POST");
    // No mode → no body (fresh authoring, backwards-compatible).
    expect(init.body).toBeUndefined();
  });

  it("generate() with mode='refine' sends a {mode:'refine'} body", async () => {
    await client.generate("p_1", undefined, "refine");
    const [, init] = fetchSpy.mock.calls[0];
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ mode: "refine" });
  });

  it("generate() forwards thinking and model while preserving omission", async () => {
    const openApi = { components: { schemas: { GenerationModeRequest: { properties: { model: {}, thinking: {} } } } } };
    fetchSpy.mockResolvedValueOnce(jsonResponse(openApi)).mockResolvedValueOnce(jsonResponse({ job_id: "j_1" }));
    await client.generate("p_1", "deepseek-secret", undefined, "enabled:48000", "deepseek-flash");
    const [, init] = fetchSpy.mock.calls.at(-1)!;
    expect(JSON.parse(init.body)).toEqual({ thinking: "enabled:48000", model: "deepseek-flash" });
    expect(init.headers["X-DeepSeek-Key"]).toBe("deepseek-secret");
    expect(init.headers["X-Anthropic-Key"]).toBeUndefined();
    fetchSpy.mockResolvedValueOnce(jsonResponse(openApi)).mockResolvedValueOnce(jsonResponse({ job_id: "j_2" }));
    await client.generate("p_1", undefined, undefined, null);
    const [, nullInit] = fetchSpy.mock.calls.at(-1)!;
    expect(JSON.parse(nullInit.body)).toEqual({ thinking: null });
  });

  it("fails closed before POST when generation controls are absent or OpenAPI cannot be read", async () => {
    for (const [response, args] of [
      [jsonResponse({ components: { schemas: { GenerationModeRequest: { properties: { model: {} } } } } }), [undefined, undefined, "disabled"]],
      [jsonResponse({ components: { schemas: { GenerationModeRequest: { properties: { thinking: {} } } } } }), [undefined, undefined, undefined, "claude-sonnet-5"]],
      [jsonResponse({ detail: "unavailable" }, 503), [undefined, undefined, "disabled"]],
    ]) {
      fetchSpy.mockReset().mockResolvedValueOnce(response);
      await expect(client.generate("p_1", ...args as [string | undefined, "fresh" | "refine" | undefined, string | null | undefined, "claude-sonnet-5" | "deepseek-flash" | undefined])).rejects.toThrow(/Generation controls are unavailable/);
      expect(fetchSpy.mock.calls).not.toEqual(expect.arrayContaining([
        expect.arrayContaining(["https://api.aethis.ai/api/v1/public/projects/p_1/generate"]),
      ]));
      expect(fetchSpy.mock.calls.every(([url]) => url === "https://api.aethis.ai/openapi.json")).toBe(true);
    }
  });

  it("listRulesets() gets /api/v1/public/projects/:id/rulesets", async () => {
    await client.listRulesets("p_1");
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/projects/p_1/rulesets");
    expect(init.method).toBe("GET");
  });

  it("archiveProject() posts to /api/v1/public/projects/:id/archive", async () => {
    await client.archiveProject("p_1");
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/projects/p_1/archive");
    expect(init.method).toBe("POST");
  });

  it("createProject() posts to /api/v1/public/projects/", async () => {
    await client.createProject("test", "s1", "domain");
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/projects/");
    expect(JSON.parse(init.body)).toEqual({ name: "test", section_id: "s1", domain: "domain" });
  });

  it("uploadSourceText() posts multipart to /api/v1/public/projects/:id/sources", async () => {
    await client.uploadSourceText("p_1", "rules.md", "The legislation says...");
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/projects/p_1/sources");
    expect(init.method).toBe("POST");
    expect(init.body).toBeInstanceOf(FormData);
  });

  it("addGuidance() posts to /api/v1/public/projects/:id/guidance", async () => {
    await client.addGuidance("p_1", "Dolphins excluded");
    const [, init] = fetchSpy.mock.calls[0];
    expect(JSON.parse(init.body)).toEqual({ guidance_text: "Dolphins excluded" });
  });

  it("addTests() posts to /api/v1/public/projects/:id/tests", async () => {
    const cases = [{ name: "c1", field_values: {}, expected_outcome: "eligible" }];
    await client.addTests("p_1", cases);
    const [, init] = fetchSpy.mock.calls[0];
    expect(JSON.parse(init.body)).toEqual({ test_cases: cases });
  });

  it("replaceTests() checks OpenAPI support then posts one replacement request", async () => {
    const cases = [{ name: "c1", field_values: {}, expected_outcome: "eligible" }];
    fetchSpy
      .mockResolvedValueOnce(jsonResponse({
        components: { schemas: { AddTestCaseRequest: { properties: { replace: { type: "boolean" } } } } },
      }))
      .mockResolvedValueOnce(jsonResponse({ added: 1, replaced: 2 }));
    await expect(client.replaceTests("p_1", cases)).resolves.toEqual({ added: 1, replaced: 2 });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[0][0]).toBe("https://api.aethis.ai/openapi.json");
    expect(fetchSpy.mock.calls[1][0]).toBe("https://api.aethis.ai/api/v1/public/projects/p_1/tests");
    expect(JSON.parse(fetchSpy.mock.calls[1][1].body)).toEqual({ test_cases: cases, replace: true });
  });

  it("replaceTests() sends the complete v1 envelope only after confirming it is supported", async () => {
    const cases = [{ name: "pending", field_values: {}, expected_outcome: "undetermined" }];
    fetchSpy
      .mockResolvedValueOnce(jsonResponse({
        components: { schemas: { AddTestCaseRequest: { properties: {
          replace: { type: "boolean" }, contract_version: { type: "integer" }, expected_review_bindings: { type: "object" },
        } } } },
      }))
      .mockResolvedValueOnce(jsonResponse({ added: 1, replaced: 2 }));
    await client.replaceTests("p_1", cases, { contract_version: 1, expected_review_bindings: {} });
    expect(JSON.parse(fetchSpy.mock.calls[1][1].body)).toEqual({
      test_cases: cases, replace: true, contract_version: 1, expected_review_bindings: {},
    });
  });

  it("replaceTests() forwards retained_passages only when the engine advertises them", async () => {
    const cases = [{ name: "c", field_values: {}, expected_outcome: "eligible" }];
    const passages = [{ id: "P1", text: "Keep this.", match: "normalized_contains" }];
    const props = { replace: { type: "boolean" }, contract_version: { type: "integer" }, expected_review_bindings: { type: "object" } };
    fetchSpy
      .mockResolvedValueOnce(jsonResponse({ components: { schemas: { AddTestCaseRequest: { properties: { ...props, retained_passages: { type: "array" } } } } } }))
      .mockResolvedValueOnce(jsonResponse({ added: 1, replaced: 0 }));
    await client.replaceTests("p_1", cases, { contract_version: 1, retained_passages: passages });
    expect(JSON.parse(fetchSpy.mock.calls[1][1].body)).toEqual({ test_cases: cases, replace: true, contract_version: 1, retained_passages: passages });

    fetchSpy.mockClear();
    fetchSpy.mockResolvedValueOnce(jsonResponse({ components: { schemas: { AddTestCaseRequest: { properties: props } } } }));
    await expect(client.replaceTests("p_1", cases, { contract_version: 1, retained_passages: passages })).rejects.toThrow(/retained_passages/);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it.each([
    [undefined, "absent"],
    [false, "false schema"],
    [null, "null schema"],
    ["boolean", "malformed schema"],
    [{ type: "string", enum: [true] }, "schema that cannot accept true"],
  ])("replaceTests() refuses a %s replacement capability before any write", async (replace) => {
    fetchSpy.mockResolvedValueOnce(jsonResponse({
      components: { schemas: { AddTestCaseRequest: { properties: replace === undefined ? {} : { replace } } } },
    }));
    await expect(client.replaceTests("p_1", [])).rejects.toMatchObject({ statusCode: 400 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("replaceTests() refuses an unreadable OpenAPI document before any write", async () => {
    fetchSpy.mockResolvedValue(errorResponse(404, "not found"));
    await expect(client.replaceTests("p_1", [])).rejects.toMatchObject({
      statusCode: 400,
      detail: expect.stringContaining("No tests were changed"),
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("replaceTests() reports a preflight transport failure without claiming a write", async () => {
    fetchSpy.mockRejectedValue(new TypeError("offline"));
    await expect(client.replaceTests("p_1", [])).rejects.toMatchObject({
      statusCode: 400,
      detail: expect.stringContaining("No tests were changed"),
    });
    expect(fetchSpy).toHaveBeenCalledTimes(4);
    expect(fetchSpy.mock.calls.every(([url]) => url.endsWith("/openapi.json"))).toBe(true);
  });

  it("replaceTests() accepts a boolean JSON Schema that allows true", async () => {
    fetchSpy
      .mockResolvedValueOnce(jsonResponse({
        components: { schemas: { AddTestCaseRequest: { properties: { replace: true } } } },
      }))
      .mockResolvedValueOnce(jsonResponse({ added: 1, replaced: 0 }));
    await expect(client.replaceTests("p_1", [])).resolves.toEqual({ added: 1, replaced: 0 });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("replaceTests() treats a failed replacement gateway response as potentially committed and does not retry", async () => {
    fetchSpy
      .mockResolvedValueOnce(jsonResponse({
        components: { schemas: { AddTestCaseRequest: { properties: { replace: { type: "boolean" } } } } },
      }))
      .mockResolvedValueOnce(errorResponse(503, "replacement failed"));
    await expect(client.replaceTests("p_1", [])).rejects.toMatchObject({ statusCode: 0 });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("replaceTests() does not retry a transport failure after capability preflight", async () => {
    fetchSpy
      .mockResolvedValueOnce(jsonResponse({
        components: { schemas: { AddTestCaseRequest: { properties: { replace: { type: "boolean" } } } } },
      }))
      .mockRejectedValueOnce(new Error("connection reset after commit"));
    await expect(client.replaceTests("p_1", [])).rejects.toMatchObject({ statusCode: 0 });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("runTests() posts to /api/v1/public/projects/:id/test-run", async () => {
    await client.runTests("p_1");
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/projects/p_1/test-run");
    expect(init.method).toBe("POST");
  });

  it("publish() posts to /api/v1/public/projects/:id/publish", async () => {
    await client.publish("p_1");
    const [url] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/projects/p_1/publish");
  });

  it("publish() forwards name in request body when provided", async () => {
    await client.publish("p_1", undefined, "Income and Affordability");
    const init = fetchSpy.mock.calls[0][1] as RequestInit;
    const body = JSON.parse(init.body as string);
    expect(body.name).toBe("Income and Affordability");
    expect(body.label).toBeUndefined();
  });

  it("publish() sends no body when neither label nor name is provided", async () => {
    await client.publish("p_1");
    const init = fetchSpy.mock.calls[0][1] as RequestInit;
    expect(init.body).toBeUndefined();
  });

  it("encodes path parameters to prevent traversal", async () => {
    await client.getSchema("../../admin/secrets");
    const [url] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/rulesets/..%2F..%2Fadmin%2Fsecrets/schema");
    expect(url).not.toContain("../../");
  });

  it("listRulebooks() gets /api/v1/public/rulebooks/", async () => {
    await client.listRulebooks();
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/rulebooks/");
    expect(init.method).toBe("GET");
    // Auth header MUST be present — the rulebooks list is tenant-scoped on
    // the engine side; an anonymous call gets HTTP 401.
    expect((init.headers as Record<string, string>)["X-API-Key"]).toBe("ak_test");
  });

  it("getRulebookSchema() preserves slug forward-slashes (namespace/name route)", async () => {
    await client.getRulebookSchema("aethis/uk-fsm");
    const [url] = fetchSpy.mock.calls[0];
    // The slash in `aethis/uk-fsm` is intentional — the engine has two route
    // variants and the slug form needs the literal `/` in the URL to hit the
    // `{namespace}/{name}/schema` matcher. Encoding it to `%2F` would route
    // to the opaque-id matcher and 404.
    expect(url).toBe("https://api.aethis.ai/api/v1/public/rulebooks/aethis/uk-fsm/schema");
  });

  it("getRulebookSchema() encodes opaque rulebook_ids that don't contain a slash", async () => {
    await client.getRulebookSchema("rb_kzZ_td0tbKW_OLRB");
    const [url] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/rulebooks/rb_kzZ_td0tbKW_OLRB/schema");
  });

  it("getRulebookSchema() rejects free-text 'opaque id' inputs that don't match the rb_ grammar", async () => {
    // The old branch (just `includes('/')`) accepted anything as an opaque
    // id. The new validator demands the rb_ prefix + url-safe charset,
    // so a bare string like '..admin' is rejected before hitting the URL.
    await expect(client.getRulebookSchema("..admin")).rejects.toThrow(/Invalid rulebook reference/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  describe("getRulebookSchema() rejects path-injection-shaped slug inputs", () => {
    // Each of these previously would have been waved through by the
    // `includes('/')` branch and shipped to the wire verbatim. The slug
    // regex is the trust boundary now.
    const adversarial = [
      ["traversal in namespace", "../admin/secrets"],
      ["traversal in name", "aethis/../admin"],
      ["query-string injection", "aethis/uk-fsm?evil=1"],
      ["fragment injection", "aethis/uk-fsm#frag"],
      ["whitespace in segment", "aethis/uk fsm"],
      ["three segments", "aethis/uk-fsm/extra"],
      ["empty namespace", "/uk-fsm"],
      ["empty name", "aethis/"],
      ["uppercase rejected", "Aethis/Uk-Fsm"],
      ["leading dash", "-aethis/uk-fsm"],
      ["null byte", "aethis/uk-fsm\x00"],
    ] as const;

    for (const [label, input] of adversarial) {
      it(label, async () => {
        await expect(client.getRulebookSchema(input)).rejects.toThrow(/Invalid rulebook reference/);
        expect(fetchSpy).not.toHaveBeenCalled();
      });
    }
  });

  it("getRulebookSchema() accepts well-formed slugs verbatim", async () => {
    await client.getRulebookSchema("aethis/uk-fsm");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("getRulebookSchema() accepts well-formed opaque ids", async () => {
    await client.getRulebookSchema("rb_kzZ_td0tbKW_OLRB");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Graph API — ruleset-map graph
// ---------------------------------------------------------------------------

describe("AethisClient graph API", () => {
  let client: AethisClient;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchSpy = vi.fn().mockResolvedValue(
      jsonResponse({ ruleset_id: "b_123", slug: "aethis/demo", name: "Demo", graph: { nodes: [] }, mermaid: "graph TD" }),
    );
    client = new AethisClient("ak_test", "https://api.aethis.ai", { fetchFn: fetchSpy, retryDelayMs: 0 });
  });

  it("getRulesetGraph() gets /api/v1/public/rulesets/:id/graph and returns the graph+mermaid shape", async () => {
    const result = (await client.getRulesetGraph("b_123")) as Record<string, unknown>;
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/rulesets/b_123/graph");
    expect(init.method).toBe("GET");
    expect(result.mermaid).toBe("graph TD");
    expect(Array.isArray((result.graph as { nodes: unknown[] }).nodes)).toBe(true);
  });

  it("getRulebookGraph() preserves slug forward-slashes (namespace/name route)", async () => {
    await client.getRulebookGraph("aethis/uk-fsm");
    const [url] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/rulebooks/aethis/uk-fsm/graph");
  });

  it("getRulebookGraph() encodes opaque rulebook_ids", async () => {
    await client.getRulebookGraph("rb_kzZ_td0tbKW_OLRB");
    const [url] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/rulebooks/rb_kzZ_td0tbKW_OLRB/graph");
  });

  it("getRulebookGraph() rejects an invalid rulebook reference", async () => {
    await expect(client.getRulebookGraph("..admin")).rejects.toThrow(/Invalid rulebook reference/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// decide() / decideRulebook() include_graph_overlay
// ---------------------------------------------------------------------------

describe("AethisClient decide() include_graph_overlay", () => {
  let client: AethisClient;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchSpy = vi.fn().mockResolvedValue(jsonResponse({ decision: "undetermined" }));
    client = new AethisClient("ak_test", "https://api.aethis.ai", { fetchFn: fetchSpy, retryDelayMs: 0 });
  });

  it("decide() sends include_graph_overlay when true", async () => {
    await client.decide("b_123", { age: 30 }, { includeGraphOverlay: true });
    const [, init] = fetchSpy.mock.calls[0];
    expect(JSON.parse(init.body).include_graph_overlay).toBe(true);
  });

  it("decide() omits include_graph_overlay when not set", async () => {
    await client.decide("b_123", { age: 30 });
    const [, init] = fetchSpy.mock.calls[0];
    expect(JSON.parse(init.body).include_graph_overlay).toBeUndefined();
  });

  it("decideRulebook() sends include_graph_overlay when true", async () => {
    await client.decideRulebook("aethis/uk-fsm", { age: 30 }, { includeGraphOverlay: true });
    const [, init] = fetchSpy.mock.calls[0];
    expect(JSON.parse(init.body).include_graph_overlay).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Rulebook authoring: createRulebook() / updateRulebook() (robot_hints)
// ---------------------------------------------------------------------------

describe("AethisClient rulebook authoring", () => {
  let client: AethisClient;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchSpy = vi.fn().mockResolvedValue(jsonResponse({ rulebook_id: "rb_new", status: "draft" }));
    client = new AethisClient("ak_test", "https://api.aethis.ai", { fetchFn: fetchSpy, retryDelayMs: 0 });
  });

  it("createRulebook() posts name + domain + robot_hints to /api/v1/public/rulebooks/", async () => {
    await client.createRulebook("UK FSM", {
      domain: "uk_fsm",
      slug: "aethis/uk-fsm",
      description: "desc",
      robotHints: { preamble: "Greet the applicant." },
    });
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/rulebooks/");
    expect(init.method).toBe("POST");
    const body = JSON.parse(init.body);
    expect(body).toEqual({
      name: "UK FSM",
      domain: "uk_fsm",
      slug: "aethis/uk-fsm",
      description: "desc",
      robot_hints: { preamble: "Greet the applicant." },
    });
  });

  it("createRulebook() defaults domain to empty string and omits unset optional fields", async () => {
    await client.createRulebook("Minimal");
    const [, init] = fetchSpy.mock.calls[0];
    expect(JSON.parse(init.body)).toEqual({ name: "Minimal", domain: "" });
  });

  it("updateRulebook() PATCHes the slug-form route with only the provided fields", async () => {
    await client.updateRulebook("aethis/uk-fsm", { robotHints: { stuck: "Ask one focused follow-up." } });
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/rulebooks/aethis/uk-fsm");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ robot_hints: { stuck: "Ask one focused follow-up." } });
  });

  it("updateRulebook() PATCHes the opaque-id route", async () => {
    await client.updateRulebook("rb_kzZ_td0tbKW_OLRB", { name: "New name" });
    const [url] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/rulebooks/rb_kzZ_td0tbKW_OLRB");
  });

  it("updateRulebook() rejects an invalid rulebook reference", async () => {
    await expect(client.updateRulebook("..admin", { name: "x" })).rejects.toThrow(/Invalid rulebook reference/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// reviewProject (Authoring Coach — ws#514)
// ---------------------------------------------------------------------------

describe("AethisClient reviewProject", () => {
  let client: AethisClient;
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchSpy = vi.fn();
    client = new AethisClient("ak_test", "https://api.aethis.ai", { fetchFn: fetchSpy, retryDelayMs: 0 });
  });

  it("POSTs to the project review endpoint with coach in the body", async () => {
    fetchSpy.mockResolvedValueOnce(jsonResponse({ project_id: "p_1", rubric_version: "1.0.0", score: 60 }));
    await client.reviewProject("p_1");
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://api.aethis.ai/api/v1/public/projects/p_1/review");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ coach: false });
  });

  it("sends the Anthropic key header only when coach=true and a key is passed", async () => {
    fetchSpy.mockResolvedValueOnce(jsonResponse({ project_id: "p_1", rubric_version: "1.0.0", score: 90, coaching: "Well grounded." }));
    await client.reviewProject("p_1", true, "sk-ant-secret");
    const [, init] = fetchSpy.mock.calls[0];
    expect(JSON.parse(init.body)).toEqual({ coach: true });
    expect(init.headers["X-Anthropic-Key"]).toBe("sk-ant-secret");
  });

  it("omits the Anthropic header when no key is supplied", async () => {
    fetchSpy.mockResolvedValueOnce(jsonResponse({ project_id: "p_1", rubric_version: "1.0.0", score: 60 }));
    await client.reviewProject("p_1", false);
    const [, init] = fetchSpy.mock.calls[0];
    expect(init.headers["X-Anthropic-Key"]).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// generateAndTest compound operation
// ---------------------------------------------------------------------------

describe("AethisClient generateAndTest", () => {
  it("chains generate → poll → runTests", async () => {
    const fetchSpy = vi.fn();
    const client = new AethisClient("ak_test", "https://api.aethis.ai", {
      fetchFn: fetchSpy,
      retryDelayMs: 0,
      pollIntervalMs: 0,
    });

    // 1. generate returns job_id
    fetchSpy.mockResolvedValueOnce(jsonResponse({ job_id: "j_1", status: "queued" }));
    // 2. first poll: still running
    fetchSpy.mockResolvedValueOnce(jsonResponse({
      project_status: "generating",
      job: { job_id: "j_1", status: "running", progress_percent: 50 },
      latest_ruleset_id: null,
    }));
    // 3. second poll: success
    fetchSpy.mockResolvedValueOnce(jsonResponse({
      project_status: "ready",
      job: { job_id: "j_1", status: "success", result_ruleset_id: "b_new" },
      latest_ruleset_id: "b_new",
    }));
    // 4. runTests
    fetchSpy.mockResolvedValueOnce(jsonResponse({
      total: 2, passed: 2, failed: 0, errors: 0,
      results: [
        { name: "c1", expected: "eligible", actual: "eligible", passed: true },
        { name: "c2", expected: "not_eligible", actual: "not_eligible", passed: true },
      ],
    }));

    const result = await client.generateAndTest("p_1") as Record<string, unknown>;
    expect(result.ruleset_id).toBe("b_new");
    expect(result.total).toBe(2);
    expect(result.passed).toBe(2);
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it("throws on generation failure", async () => {
    const fetchSpy = vi.fn();
    const client = new AethisClient("ak_test", "https://api.aethis.ai", {
      fetchFn: fetchSpy,
      retryDelayMs: 0,
      pollIntervalMs: 0,
    });

    fetchSpy.mockResolvedValueOnce(jsonResponse({ job_id: "j_1", status: "queued" }));
    fetchSpy.mockResolvedValueOnce(jsonResponse({
      project_status: "failed",
      job: { job_id: "j_1", status: "failed", error_message: "Syntax error in source" },
    }));

    await expect(client.generateAndTest("p_1")).rejects.toThrow(/Syntax error in source/);
  });

  it("retains the terminal authoring configuration on generation failure", async () => {
    const fetchSpy = vi.fn();
    const client = new AethisClient("ak_test", "https://api.aethis.ai", {
      fetchFn: fetchSpy, retryDelayMs: 0, pollIntervalMs: 0,
    });
    const config = { model: "deepseek-flash", warnings: [{ code: "thinking_budget_ignored", message: "untrusted warning" }] };
    fetchSpy.mockResolvedValueOnce(jsonResponse({ job_id: "j_1" }));
    fetchSpy.mockResolvedValueOnce(jsonResponse({ job: { status: "failed", error_message: "provider rejected", authoring_config: config } }));
    const error = await client.generateAndTest("p_1").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AethisAPIError);
    expect((error as AethisAPIError).data).toEqual(config);
  });

  it("keeps the admission receipt when timeout precedes the first status", async () => {
    const config = {model: "deepseek-flash", thinking_source: "request"};
    const fetchSpy = vi.fn().mockResolvedValueOnce(jsonResponse({job_id: "j_1", authoring_config: config}));
    const client = new AethisClient("ak_test", "https://api.aethis.ai", {fetchFn: fetchSpy, pollTimeoutMs: 0});
    const error = await client.generateAndTest("p_1").catch((e: unknown) => e);
    expect((error as AethisAPIError).data).toEqual(config);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("keeps the admitted receipt on a failed status fetch", async () => {
    const config = {model: "deepseek-flash"};
    const fetchSpy = vi.fn().mockResolvedValueOnce(jsonResponse({job_id: "j_1", authoring_config: config}))
      .mockResolvedValueOnce(jsonResponse({detail: "status unavailable"}, 400));
    const client = new AethisClient("ak_test", "https://api.aethis.ai", {fetchFn: fetchSpy});
    const error = await client.generateAndTest("p_1").catch((e: unknown) => e);
    expect((error as AethisAPIError).statusCode).toBe(400);
    expect((error as AethisAPIError).data).toEqual(config);
  });

  it("ignores another job's receipt while waiting for the admitted job", async () => {
    const config = {model: "deepseek-flash"};
    const fetchSpy = vi.fn().mockResolvedValueOnce(jsonResponse({job_id: "j_1", authoring_config: config}))
      .mockResolvedValueOnce(jsonResponse({job: {job_id: "old", status: "failed", authoring_config: {model: "wrong"}}}))
      .mockResolvedValueOnce(jsonResponse({latest_ruleset_id: "rs_1", job: {job_id: "j_1", status: "success", authoring_config: config}}))
      .mockResolvedValueOnce(jsonResponse({passed: 1, authoring_config: {model: "unrelated test receipt"}}));
    const client = new AethisClient("ak_test", "https://api.aethis.ai", {fetchFn: fetchSpy, pollIntervalMs: 0});
    const result = await client.generateAndTest("p_1") as Record<string, unknown>;
    expect(result.authoring_config).toEqual(config);
  });

  it("throws on timeout", async () => {
    const fetchSpy = vi.fn();
    const client = new AethisClient("ak_test", "https://api.aethis.ai", {
      fetchFn: fetchSpy,
      retryDelayMs: 0,
      pollIntervalMs: 0,
      pollTimeoutMs: 1, // immediate timeout
    });

    fetchSpy.mockResolvedValueOnce(jsonResponse({ job_id: "j_1", status: "queued" }));
    fetchSpy.mockResolvedValue(jsonResponse({
      project_status: "generating",
      job: { job_id: "j_1", status: "running", progress_percent: 10 },
    }));

    await expect(client.generateAndTest("p_1")).rejects.toThrow(/timed out/i);
  });
});

// ---------------------------------------------------------------------------
// sanitizeProgressDetail (#34) — stderr log redaction
// ---------------------------------------------------------------------------

describe("sanitizeProgressDetail", () => {
  it("strips C0 control characters except TAB", () => {
    const raw = "hello\x00world\x07\x08\x1bdone\ttab";
    expect(sanitizeProgressDetail(raw)).toBe("helloworlddone\ttab");
  });

  it("strips embedded newlines and CR", () => {
    expect(sanitizeProgressDetail("a\nb\rc")).toBe("abc");
  });

  it("strips DEL (0x7F)", () => {
    expect(sanitizeProgressDetail("a\x7Fb")).toBe("ab");
  });

  it("caps long output at 120 visible characters and appends …", () => {
    const raw = "x".repeat(500);
    const out = sanitizeProgressDetail(raw);
    // Truncated body + the ellipsis character.
    expect(out.length).toBe(121);
    expect(out.endsWith("…")).toBe(true);
    expect(out.startsWith("x".repeat(120))).toBe(true);
  });

  it("returns the body untouched when at or below the cap", () => {
    const raw = "x".repeat(120);
    expect(sanitizeProgressDetail(raw)).toBe(raw);
  });

  it("keeps the rejection the API appends, which starts past the 120 cap", () => {
    const head = "Turn 7/20: " + "x".repeat(200);
    const rejection = "PARSE ERROR: line 4: Unknown Operator value: STARTS_WITH\x1b " + "y".repeat(400);
    const out = sanitizeProgressDetail(`${head} — last rejection: ${rejection}`);
    expect(out.startsWith(`${head.slice(0, 120)}… — last rejection: PARSE ERROR`)).toBe(true);
    expect(out).toContain("Unknown Operator value: STARTS_WITH ");
    expect(out).not.toContain("\x1b");
    // The rejection is capped too: 300 characters, as the API sends at most.
    expect(out.split(" — last rejection: ")[1].length).toBe(301);
  });

  it("names the refused property from a list-shaped 422 detail, without echoing its value", async () => {
    const body = {
      detail: [{ type: "extra_forbidden", loc: ["body", "expected_fields", 0, "value_spaec"], msg: "Extra inputs are not permitted", input: "submitted-value" }],
    };
    const fetchFn = vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      headers: new Headers(),
      json: async () => body,
      text: async () => JSON.stringify(body),
    } as unknown as Response);
    const client = new AethisClient("ak_test", "https://api.aethis.ai", { fetchFn, retryDelayMs: 0 });

    const error = await client.setFieldSpec("p_1", [{ key: "k", sort: "Bool" }]).catch((e: unknown) => e);

    expect((error as AethisAPIError).detail).toBe(
      "body.expected_fields.0.value_spaec: Extra inputs are not permitted",
    );
  });

  it("redacts control chars even when AETHIS_MCP_VERBOSE would gate full output (helper itself ignores the env)", () => {
    // sanitizeProgressDetail is invariant under env; the env gate is in
    // the caller. Confirm by setting and unsetting.
    const saved = process.env.AETHIS_MCP_VERBOSE;
    try {
      process.env.AETHIS_MCP_VERBOSE = "1";
      expect(sanitizeProgressDetail("a\x00b")).toBe("ab");
      delete process.env.AETHIS_MCP_VERBOSE;
      expect(sanitizeProgressDetail("a\x00b")).toBe("ab");
    } finally {
      if (saved === undefined) delete process.env.AETHIS_MCP_VERBOSE;
      else process.env.AETHIS_MCP_VERBOSE = saved;
    }
  });
});
