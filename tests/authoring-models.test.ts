import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  AUTHORING_MODELS,
  LEGACY_AUTHORING_MODELS,
  isAuthoringModel,
} from "../src/generated/authoring-models.js";
import { resolveGenerationCredential } from "../src/credentials.js";

describe("authoring model union", () => {
  it("is exactly the engine's AuthoringModel set", () => {
    expect(AUTHORING_MODELS).toEqual(["claude-sonnet-5-5", "deepseek-flash", "claude-sonnet-5"]);
    expect(LEGACY_AUTHORING_MODELS).toEqual(["claude-sonnet-5"]);
  });

  it("does not expose catalogued non-authoring models", () => {
    for (const model of ["gpt-5.4", "gemini-3.1-pro", "deepinfra-deepseek-v4.1-flash"]) {
      expect(isAuthoringModel(model)).toBe(false);
    }
  });

  it("rejects an out-of-set model locally, before a provider call", async () => {
    await expect(resolveGenerationCredential({}, "gpt-5.4" as never)).rejects.toThrow(
      "Unsupported authoring model",
    );
  });

  it("keeps the generated TS in sync with its committed source", () => {
    const output = execFileSync(process.execPath, ["scripts/gen-authoring-models.mjs", "--check"], {
      cwd: process.cwd(),
      encoding: "utf8",
    });
    expect(output).toContain("authoring models: ok");
  });
});
