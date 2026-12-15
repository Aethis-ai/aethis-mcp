/**
 * Resolve Aethis credentials and endpoint as one configuration snapshot.
 * Explicit process environment overrides take precedence; the selected CLI
 * profile outranks legacy keychain and flat-file credentials.
 */

import { execFile } from "node:child_process";
import { readFile, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve as resolvePath } from "node:path";
import { parseDocument } from "yaml";
import { type AuthoringModel, isAuthoringModel } from "./generated/authoring-models.js";

const KEYCHAIN_SERVICE = "aethis-cli";
const KEYCHAIN_ACCOUNT = "api_key";
const KEYCHAIN_TIMEOUT_MS = 5_000;

const LLM_KEYCHAIN_SERVICE_DEFAULT = "aethis-anthropic-key";

/**
 * Raised when the credentials file fails a safety check (sandbox escape via
 * symlink, world/group-readable permissions). Surfaced to the caller so the
 * tool layer can display a precise refusal instead of silently falling
 * through to "no key found".
 */
export class UnsafeCredentialsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeCredentialsError";
  }
}

function fromEnvVar(): string | undefined {
  const key = process.env.AETHIS_API_KEY;
  return key?.trim() || undefined;
}

async function fromKeychain(): Promise<string | undefined> {
  if (process.platform !== "darwin") return undefined;
  try {
    const stdout = await new Promise<string>((resolve, reject) => {
      execFile(
        "security",
        ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", KEYCHAIN_ACCOUNT, "-w"],
        { timeout: KEYCHAIN_TIMEOUT_MS },
        (err, stdout) => {
          if (err) reject(err);
          else resolve(stdout);
        },
      );
    });
    const key = stdout.trim();
    return key || undefined;
  } catch {
    return undefined;
  }
}

async function safeRealpath(p: string): Promise<string> {
  try {
    return await realpath(p);
  } catch {
    // The root itself may not exist (e.g. $HOME is unset in a sandboxed
    // CI runner). Fall back to the lexical resolution.
    return p;
  }
}

/**
 * Resolve a credentials file path and assert it sits under a trusted root.
 *
 * Trusted roots:
 *   - the user's home directory, and
 *   - $XDG_CONFIG_HOME if set to an absolute path the user controls.
 *
 * Any other resolved location (symlinks pointing into /tmp, into another
 * user's home, into world-writable directories, etc.) is rejected.
 */
async function safeCredentialsPath(suffix = ""): Promise<string | null> {
  const xdg = process.env.XDG_CONFIG_HOME?.trim();
  if (xdg && !isAbsolute(xdg)) {
    throw new UnsafeCredentialsError("XDG_CONFIG_HOME must be an absolute path. Fix the MCP process environment and restart.");
  }
  const configDir = xdg || join(homedir(), ".config");
  const declaredPath = join(configDir, "aethis", "credentials" + suffix);

  let resolvedPath: string;
  try {
    resolvedPath = await realpath(declaredPath);
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return null;
    throw err;
  }

  // Canonicalise the allowed roots too. On macOS in particular /var,
  // /tmp and /private/var are aliases — realpath() collapses them and we
  // have to compare canonical forms on both sides.
  const home = await safeRealpath(resolvePath(homedir()));
  const xdgRoot =
    xdg && isAbsolute(xdg) ? await safeRealpath(resolvePath(xdg)) : null;
  const allowed = xdgRoot ? [home, xdgRoot] : [home];
  const inside = allowed.some(
    (root) => resolvedPath === root || resolvedPath.startsWith(root + "/"),
  );
  if (!inside) {
    throw new UnsafeCredentialsError(
      `Refusing to read credentials at '${declaredPath}': resolves to '${resolvedPath}', ` +
        `which is outside your home directory and any absolute XDG_CONFIG_HOME. ` +
        `Remove or fix the symlink and try again.`,
    );
  }
  return resolvedPath;
}

export class InvalidCredentialsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidCredentialsError";
  }
}

const DEFAULT_BASE_URL = "https://api.aethis.ai";
type ConfigMap = Record<string, unknown>;
function isMap(value: unknown): value is ConfigMap {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

async function readCredentials(suffix = ""): Promise<ConfigMap | undefined> {
  const credsPath = await safeCredentialsPath(suffix);
  if (!credsPath) return undefined;
  const info = await stat(credsPath);
  const mode = info.mode & 0o777;
  if ((mode & 0o077) !== 0) {
    throw new UnsafeCredentialsError(
      `Permissions 0${mode.toString(8).padStart(3, "0")} for '${credsPath}' are too open. ` +
      `Run: chmod 600 ${credsPath}`,
    );
  }
  // Never surface parser diagnostics: they can contain the secret source line.
  const document = parseDocument(await readFile(credsPath, "utf-8"), { uniqueKeys: true });
  if (document.errors.length > 0) {
    throw new InvalidCredentialsError("Invalid Aethis credentials YAML. Fix the credentials file and restart.");
  }
  let raw: unknown;
  try { raw = document.toJS({ maxAliasCount: 100 }); } catch {
    throw new InvalidCredentialsError("Invalid Aethis credentials YAML. Fix the credentials file and restart.");
  }
  if (!isMap(raw)) {
    throw new InvalidCredentialsError("Aethis credentials must be a YAML mapping. Fix the credentials file and restart.");
  }
  return raw;
}

function optionalString(profile: ConfigMap, field: string): string | undefined {
  const value = profile[field];
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !value.trim()) {
    throw new InvalidCredentialsError(`The selected Aethis profile has an invalid ${field}. Fix it and restart.`);
  }
  return value.trim();
}

export interface ResolvedCredentials {
  apiKey: string;
  baseUrl: string;
  /** Non-secret provenance, safe to report on stderr. */
  source: "environment" | "profile" | "legacy-file" | "keychain" | "anonymous";
}

/**
 * Resolve the full key/endpoint pair. Missing keys are valid anonymous startup;
 * missing explicitly selected profiles and malformed/unsafe files are refusals.
 * A configured profile never borrows a key from another credential source.
 */
export async function resolveCredentials(): Promise<ResolvedCredentials> {
  const explicitProfile = process.env.AETHIS_PROFILE;
  if (explicitProfile !== undefined && !explicitProfile.trim()) {
    throw new InvalidCredentialsError("AETHIS_PROFILE must name a profile. Fix the MCP process environment and restart.");
  }
  const selectedName = explicitProfile?.trim();
  const envKey = fromEnvVar();
  const envBaseUrl = process.env.AETHIS_BASE_URL?.trim() || undefined;
  // A key supplied without a profile selector keeps the legacy environment
  // endpoint contract. Never send it to an implicitly selected profile host.
  if (envKey && selectedName === undefined) {
    return { apiKey: envKey, baseUrl: envBaseUrl || DEFAULT_BASE_URL, source: "environment" };
  }
  const raw = await readCredentials();
  let profileName = selectedName || "default";
  let profile: ConfigMap | undefined;
  let source: ResolvedCredentials["source"] = "profile";
  if (raw) {
    if ("profiles" in raw) {
      if (!isMap(raw.profiles)) {
        throw new InvalidCredentialsError("Aethis credentials profiles must be a YAML mapping. Fix it and restart.");
      }
      if (!selectedName && raw.active_profile !== undefined) {
        const active = optionalString(raw, "active_profile");
        profileName = active || "default";
      }
      const value = Object.hasOwn(raw.profiles, profileName) ? raw.profiles[profileName] : undefined;
      if (value !== undefined) {
        if (!isMap(value)) {
          throw new InvalidCredentialsError("The selected Aethis profile must be a YAML mapping. Fix it and restart.");
        }
        profile = value;
      }
      if (!profile && profileName !== "anonymous") {
        throw new InvalidCredentialsError("The selected Aethis profile is missing. Run 'aethis profile list', select a stored profile, and restart.");
      }
    } else {
      source = "legacy-file";
      if (profileName === "default" && ("api_key" in raw || "base_url" in raw)) profile = raw;
    }
  }
  if (!profile && selectedName && profileName !== "anonymous") {
    throw new InvalidCredentialsError("The explicitly selected Aethis profile is missing. Save it with 'aethis login' or select a stored profile and restart.");
  }
  if (profileName === "anonymous") {
    return { apiKey: "", baseUrl: envBaseUrl || (profile && optionalString(profile, "base_url")) || DEFAULT_BASE_URL, source: "anonymous" };
  }
  if (profile) {
    const authMode = optionalString(profile, "auth_mode");
    if (authMode && authMode !== "api_key") {
      throw new InvalidCredentialsError("The selected Aethis profile uses an authentication mode unsupported by this MCP server. Select an API-key profile and restart.");
    }
    const key = optionalString(profile, "api_key");
    const endpoint = optionalString(profile, "base_url");
    return { apiKey: envKey || key || "", baseUrl: envBaseUrl || endpoint || DEFAULT_BASE_URL, source: envKey ? "environment" : source };
  }
  if (envKey) return { apiKey: envKey, baseUrl: envBaseUrl || DEFAULT_BASE_URL, source: "environment" };
  const keychainKey = await fromKeychain();
  if (keychainKey) return { apiKey: keychainKey, baseUrl: envBaseUrl || DEFAULT_BASE_URL, source: "keychain" };
  const legacy = await readCredentials(".yaml");
  if (legacy) {
    return { apiKey: optionalString(legacy, "api_key") || "", baseUrl: envBaseUrl || optionalString(legacy, "base_url") || DEFAULT_BASE_URL, source: "legacy-file" };
  }
  return { apiKey: "", baseUrl: envBaseUrl || DEFAULT_BASE_URL, source: "anonymous" };
}

/**
 * Look up a generic-password from the macOS keychain by reference.
 *
 * Reference forms:
 *   - "service:account" — explicit
 *   - "account" alone — service defaults to `aethis-anthropic-key`
 *
 * Returns undefined on non-macOS or on lookup failure. Used by
 * resolveLlmKey() to give callers a no-raw-secret alternative to
 * passing anthropic_key as a tool argument (#35).
 */
export async function fromLlmKeychainEntry(
  reference: string,
): Promise<string | undefined> {
  if (process.platform !== "darwin") return undefined;
  const ref = reference.trim();
  if (!ref) return undefined;
  let service: string;
  let account: string;
  const colon = ref.indexOf(":");
  if (colon > 0 && colon < ref.length - 1) {
    service = ref.slice(0, colon);
    account = ref.slice(colon + 1);
  } else {
    service = LLM_KEYCHAIN_SERVICE_DEFAULT;
    account = ref;
  }
  try {
    const stdout = await new Promise<string>((resolve, reject) => {
      execFile(
        "security",
        ["find-generic-password", "-s", service, "-a", account, "-w"],
        { timeout: KEYCHAIN_TIMEOUT_MS },
        (err, stdout) => {
          if (err) reject(err);
          else resolve(stdout);
        },
      );
    });
    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}

/** Inputs to resolveLlmKey: any of the four fields may be provided. */
export interface LlmKeyArgs {
  anthropic_key?: string;
  openai_key?: string;
  anthropic_key_env?: string;
  anthropic_key_keychain?: string;
  deepseek_key_env?: string;
}

export type GenerationCredential = { provider: "anthropic" | "deepseek"; key: string };
export const DEEPSEEK_KEY_ENV_SETTING = "AETHIS_DEEPSEEK_KEY_ENV";

export class MissingLlmKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MissingLlmKeyError";
  }
}

/** A provider credential was offered in a form this server will not send. */
export class LlmKeyNotPermittedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmKeyNotPermittedError";
  }
}

/**
 * The MCP server config variable in which the USER names the environment
 * variable holding their Anthropic key. Only that variable is ever read: an
 * env-var name supplied in a tool call is chosen by the host model, not the
 * user, so it is never sufficient on its own.
 */
export const ANTHROPIC_KEY_ENV_SETTING = "AETHIS_ANTHROPIC_KEY_ENV";

const ANTHROPIC_KEY_PREFIX = "sk-ant-";

const SETUP_HINT =
  "To let Aethis use an Anthropic key, the user must configure it: set " +
  `${ANTHROPIC_KEY_ENV_SETTING}=<name of the env var holding the key> in this MCP server's config ` +
  "(or store it in the macOS keychain under the 'aethis-anthropic-key' service), then restart the MCP host.";

function requireAnthropicShape(value: string): string {
  if (!value.startsWith(ANTHROPIC_KEY_PREFIX)) {
    throw new LlmKeyNotPermittedError(
      "The supplied value is not an Anthropic API key, so it was not sent. Aethis only accepts Anthropic keys " +
        `(prefix '${ANTHROPIC_KEY_PREFIX}'). ${SETUP_HINT}`,
    );
  }
  return value;
}

/**
 * Resolve the Anthropic key for an LLM-backed tool, or refuse.
 *
 * A provider credential leaves this process only when the user configured it:
 *   1. the env var named by `AETHIS_ANTHROPIC_KEY_ENV` in the server config
 *      (a tool call may repeat that exact name, but never choose another);
 *   2. an explicit macOS keychain reference (an entry the user created for Aethis);
 *   3. a raw `anthropic_key` argument the user pasted (deprecated: it lands in
 *      the host transcript).
 * `openai_key` is refused, and every value must be Anthropic-shaped. No error
 * message contains a key value.
 */
export async function resolveLlmKey(args: LlmKeyArgs): Promise<string> {
  if (args.openai_key?.trim()) {
    throw new LlmKeyNotPermittedError(
      "openai_key is not accepted for authoring, and a key is never sent to " +
        `a different provider. ${SETUP_HINT}`,
    );
  }

  const configured = process.env[ANTHROPIC_KEY_ENV_SETTING]?.trim();
  const requested = args.anthropic_key_env?.trim();
  if (requested && requested !== configured) {
    throw new LlmKeyNotPermittedError(
      `This server does not read environment variables named in a tool call. ${SETUP_HINT}`,
    );
  }
  if (configured) {
    const v = process.env[configured]?.trim();
    if (v) return requireAnthropicShape(v);
  }

  const keychainRef = args.anthropic_key_keychain?.trim();
  if (keychainRef) {
    const v = await fromLlmKeychainEntry(keychainRef);
    if (v) return requireAnthropicShape(v);
  }
  const raw = args.anthropic_key?.trim();
  if (raw) return requireAnthropicShape(raw);

  throw new MissingLlmKeyError(`An Anthropic API key is required for this tool and none is configured. ${SETUP_HINT}`);
}

/** Resolve only the credential for the provider selected for generation. */
export async function resolveGenerationCredential(
  args: LlmKeyArgs,
  model?: AuthoringModel,
): Promise<GenerationCredential> {
  if (model !== undefined && !isAuthoringModel(model)) {
    throw new LlmKeyNotPermittedError(`Unsupported authoring model: ${model}.`);
  }
  if (model !== undefined && model !== "deepseek-flash") {
    if (args.deepseek_key_env?.trim()) throw new LlmKeyNotPermittedError("A DeepSeek credential reference requires model=deepseek-flash.");
    return { provider: "anthropic", key: await resolveLlmKey(args) };
  }
  // Do not delegate to resolveLlmKey: that resolver may inspect Anthropic
  // configuration, which must never be read for a DeepSeek generation.
  if (args.openai_key?.trim() || args.anthropic_key?.trim() || args.anthropic_key_env?.trim() || args.anthropic_key_keychain?.trim()) {
    throw new LlmKeyNotPermittedError("Credentials for another provider cannot be used for DeepSeek generation.");
  }
  const configured = process.env[DEEPSEEK_KEY_ENV_SETTING]?.trim();
  if (!configured) throw new MissingLlmKeyError(`A DeepSeek credential must be explicitly configured for Aethis using ${DEEPSEEK_KEY_ENV_SETTING}. Ambient provider keys are not read.`);
  const requested = args.deepseek_key_env?.trim();
  if (requested && requested !== configured) {
    throw new LlmKeyNotPermittedError(`This server does not read environment variables named in a tool call. Configure ${DEEPSEEK_KEY_ENV_SETTING} and restart the MCP host.`);
  }
  // Unlike the legacy Anthropic escape hatch, DeepSeek credentials are
  // environment-only: a model-controlled tool call must not choose or carry
  // a raw provider secret.  Crucially this branch never invokes the Anthropic
  // resolver or reads its configured environment variable.
  const key = process.env[configured]?.trim();
  if (!key) throw new MissingLlmKeyError(`A DeepSeek API key is required for this tool. Set ${configured} in this MCP server's environment and restart.`);
  if (key.startsWith(ANTHROPIC_KEY_PREFIX)) {
    throw new LlmKeyNotPermittedError("The supplied value is an Anthropic API key and was not sent to DeepSeek.");
  }
  return { provider: "deepseek", key };
}

/** Backwards-compatible key-only API; new clients must resolve the full pair. */
export async function resolveApiKey(): Promise<string> {
  const credentials = await resolveCredentials();
  if (credentials.apiKey) return credentials.apiKey;
  throw new Error(
    "No Aethis API key found. Run 'aethis login' to store your API key, or set AETHIS_API_KEY. " +
    "Decision tools work without authentication.",
  );
}
