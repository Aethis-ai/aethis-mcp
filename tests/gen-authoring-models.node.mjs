// Regression tests for scripts/gen-authoring-models.mjs, run with `node --test`
// (no dependencies). Every case runs a copy of the generator inside a temporary
// tree with a synthetic engine source, so the committed files are never touched.
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = "scripts/gen-authoring-models.mjs";
const SOURCE = "src/generated/authoring-models.source.json";
const TS = "src/generated/authoring-models.ts";
const ENV = "AETHIS_AUTHORING_MODELS_SOURCE";

const scratch = mkdtempSync(join(tmpdir(), "gen-authoring-models-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

let n = 0;
/** A copy of the generator plus the committed generated pair. */
function sandbox() {
  const dir = join(scratch, `case-${n++}`);
  for (const rel of [SCRIPT, SOURCE, TS]) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    copyFileSync(join(repo, rel), join(dir, rel));
  }
  return dir;
}

function engineSource(dir, models) {
  const file = join(dir, "upstream", "models.py");
  mkdirSync(dirname(file), { recursive: true });
  const literal = models.map((m) => `    "${m}",`).join("\n");
  writeFileSync(file, `from typing import Literal\n\nAuthoringModel = Literal[\n${literal}\n]\n`);
  return file;
}

function run(dir, args, env = {}) {
  const childEnv = { ...process.env, ...env };
  if (!(ENV in env)) delete childEnv[ENV];
  return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, env: childEnv, encoding: "utf8" });
}

const read = (dir, rel) => readFileSync(join(dir, rel), "utf8");
const MODELS = ["claude-sonnet-5-5", "deepseek-flash", "claude-sonnet-5"];

test("committed generated pair carries no source-tree path", () => {
  for (const rel of [SOURCE, TS]) {
    const text = read(repo, rel);
    assert.doesNotMatch(text, /\.\.\//, `${rel} references a relative path`);
    assert.doesNotMatch(text, /\.py\b/, `${rel} references an engine source file`);
  }
  assert.deepEqual(JSON.parse(read(repo, SOURCE)).models, MODELS);
});

test("generator carries no default engine source path", () => {
  const text = read(repo, SCRIPT);
  assert.doesNotMatch(text, /\.\.\//, "generator references a relative path");
  assert.doesNotMatch(text, /\.py\b/, "generator references an engine source file");
});

test("standalone --check passes on the committed pair", () => {
  const r = run(sandbox(), ["--check"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /authoring models: ok \(3:/);
});

test("standalone --check fails when the TS is stale", () => {
  const dir = sandbox();
  writeFileSync(join(dir, TS), read(dir, TS).replace('"deepseek-flash",\n', ""));
  const r = run(dir, ["--check"]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /authoring-models\.ts is stale/);
});

for (const [how, args, env] of [
  ["argument", (f) => ["--check", "--engine-source", f], () => ({})],
  ["argument=", (f) => ["--check", `--engine-source=${f}`], () => ({})],
  ["env", () => ["--check"], (f) => ({ [ENV]: f })],
]) {
  test(`upstream --check via ${how} passes when the engine matches`, () => {
    const dir = sandbox();
    const file = engineSource(dir, MODELS);
    const r = run(dir, args(file), env(file));
    assert.equal(r.status, 0, r.stderr);
  });

  test(`upstream --check via ${how} fails on engine drift`, () => {
    const dir = sandbox();
    const file = engineSource(dir, [...MODELS, "new-model"]);
    const r = run(dir, args(file), env(file));
    assert.equal(r.status, 1);
    assert.match(r.stderr, /source\.json models/);
  });
}

test("a configured missing source fails", () => {
  const dir = sandbox();
  const missing = join(dir, "nope.py");
  for (const r of [
    run(dir, ["--check", "--engine-source", missing]),
    run(dir, ["--write", "--engine-source", missing]),
    run(dir, ["--check"], { [ENV]: missing }),
  ]) {
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stderr, /not found/);
  }
  assert.equal(read(dir, SOURCE), read(repo, SOURCE));
  assert.equal(read(dir, TS), read(repo, TS));
});

test("a configured source without the Literal fails", () => {
  const dir = sandbox();
  const file = join(dir, "bad.py");
  writeFileSync(file, "x = 1\n");
  const r = run(dir, ["--write", "--engine-source", file]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /AuthoringModel Literal not found/);
  assert.equal(read(dir, SOURCE), read(repo, SOURCE));
});

test("a configured empty Literal fails", () => {
  const dir = sandbox();
  const r = run(dir, ["--check", "--engine-source", engineSource(dir, [])]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /empty/);
});

test("an empty configured value fails", () => {
  const dir = sandbox();
  assert.equal(run(dir, ["--check"], { [ENV]: "" }).status, 1);
  assert.equal(run(dir, ["--check", "--engine-source"]).status, 1);
  assert.equal(run(dir, ["--check", "--engine-source="]).status, 1);
});

test("upstream --write regenerates the pair without exposing the local path", () => {
  const dir = sandbox();
  const file = engineSource(dir, [...MODELS, "new-model"]);
  const r = run(dir, ["--write", "--engine-source", file]);
  assert.equal(r.status, 0, r.stderr);
  const source = read(dir, SOURCE);
  const ts = read(dir, TS);
  assert.deepEqual(JSON.parse(source).models, [...MODELS, "new-model"]);
  assert.match(ts, /"new-model",/);
  for (const text of [source, ts]) {
    assert.ok(!text.includes(dir), "generated output exposes the local path");
    assert.ok(!text.includes(scratch), "generated output exposes the local path");
    assert.doesNotMatch(text, /models\.py|upstream/);
  }
  assert.equal(run(dir, ["--check", "--engine-source", file]).status, 0);
  assert.equal(run(dir, ["--check"]).status, 0);
});

test("standalone --check fails when the source label carries a path", () => {
  const dir = sandbox();
  const source = JSON.parse(read(dir, SOURCE));
  writeFileSync(join(dir, SOURCE), JSON.stringify({ ...source, source: "../elsewhere/models.py" }, null, 2) + "\n");
  const r = run(dir, ["--check"]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /source\.json label is stale/);
  assert.equal(run(dir, ["--write"]).status, 0);
  assert.equal(read(dir, SOURCE), read(repo, SOURCE));
});

test("standalone --write regenerates the pair from the committed models", () => {
  const dir = sandbox();
  writeFileSync(join(dir, TS), "stale\n");
  const r = run(dir, ["--write"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(read(dir, TS), read(repo, TS));
  assert.equal(read(dir, SOURCE), read(repo, SOURCE));
});
