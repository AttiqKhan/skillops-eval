import { anthropicProvider } from "./anthropic.js";
import { openaiProvider } from "./openai.js";
import { googleProvider } from "./google.js";
import { mockProvider } from "./mock.js";

const KEY_ENV = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  google: "GEMINI_API_KEY",
};

/** "anthropic/claude-opus-5-5" -> { provider: "anthropic", model: "claude-opus-5-5" } */
export function parseModelSpec(spec) {
  const s = spec.trim();
  const i = s.indexOf("/");
  if (i <= 0) throw new Error(`Model "${s}" must look like provider/model, e.g. anthropic/claude-opus-5-5`);
  let provider = s.slice(0, i).toLowerCase();
  if (provider === "gemini") provider = "google";
  if (provider === "claude") provider = "anthropic";
  return { provider, model: s.slice(i + 1) };
}

/** Returns a provider, or null with a reason when its API key is missing. */
export function createProvider(spec, env = process.env, opts = {}) {
  const { provider, model } = parseModelSpec(spec);
  if (provider === "mock") return { provider: mockProvider(model) };
  const keyVar = KEY_ENV[provider];
  if (!keyVar) throw new Error(`Unknown provider "${provider}". Use anthropic, openai, google or mock.`);
  const apiKey = env[keyVar] || (provider === "google" ? env.GOOGLE_API_KEY : undefined);
  if (!apiKey) return { provider: null, skipped: `${spec}: ${keyVar} is not set` };
  const common = { apiKey, effort: opts.effort, baseURL: env.OPENAI_BASE_URL };
  if (provider === "anthropic") return { provider: anthropicProvider(model, common) };
  if (provider === "openai") return { provider: openaiProvider(model, common) };
  return { provider: googleProvider(model, common) };
}
