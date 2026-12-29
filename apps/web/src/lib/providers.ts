import type { ProviderId } from "@apv/core";
import { FREE_MODEL_ORIGIN } from "./free-model.ts";

/** The router's model name for the rule-based check of a pasted paper without a key; the activity log names the mode by it. */
export const RULE_MODEL = "rule-based-check";
/** The same for the replay of a recorded run: this, then the live model's name. */
export const RECORDED_MODEL = "recorded: ";

export interface ProviderPreset {
  id: ProviderId;
  label: string;
  baseUrl: string;
  model: string;
  keyPrefixes: string[];
  keyUrl: string;
}

// Base URLs, default models and key prefixes follow the spec repository's reference runtime
// (examples/*/runtime/ui.js), so a key typed by a visitor or by the conformance check goes
// to the provider that issued it.
export const PROVIDERS: ProviderPreset[] = [
  { id: "otari", label: "Otari", baseUrl: "https://api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash", keyPrefixes: ["otk_"], keyUrl: "https://otari.ai/dashboard#/keys" },
  { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-5.5", keyPrefixes: ["sk-proj-", "sk-svcacct-", "sk-"], keyUrl: "https://platform.openai.com/api-keys" },
  { id: "anthropic", label: "Anthropic", baseUrl: "https://api.anthropic.com/v1", model: "claude-opus-5-5", keyPrefixes: ["sk-ant-"], keyUrl: "https://console.anthropic.com/settings/keys" },
  { id: "gemini", label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "models/gemini-3.8-flash", keyPrefixes: ["AIza", "AQ."], keyUrl: "https://aistudio.google.com/apikey" },
  { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "nvidia/nemotron-3.5-super-vl:free", keyPrefixes: ["sk-or-"], keyUrl: "https://openrouter.ai/settings/keys" },
  { id: "custom", label: "Other (OpenAI-compatible)", baseUrl: "", model: "", keyPrefixes: [], keyUrl: "" },
];

/** Not in PROVIDERS: it is not a key provider. The visitor opts in from the model settings when the Worker is on. */
export const SHARED_PRESET: ProviderPreset = { id: "publisher", label: "Shared free model", baseUrl: `${FREE_MODEL_ORIGIN}/v1`, model: "", keyPrefixes: [], keyUrl: "" };

const OTARI_EU = { prefix: "otk_v1_eu_", baseUrl: "https://eu.api.otari.ai/api/v1" };

export function presetOf(id: ProviderId): ProviderPreset {
  if (id === "publisher") return SHARED_PRESET;
  return PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0]!;
}

/** The provider whose longest key prefix matches, or null. */
export function providerForKey(key: string): ProviderPreset | null {
  const k = key.trim();
  let best: ProviderPreset | null = null;
  let len = 0;
  for (const p of PROVIDERS) {
    for (const prefix of p.keyPrefixes) {
      if (k.startsWith(prefix) && prefix.length > len) {
        best = p;
        len = prefix.length;
      }
    }
  }
  return best;
}

/** Otari keys belong to one region; EU keys go to the EU gateway. */
export function baseUrlFor(id: ProviderId, key: string, customBaseUrl: string): string {
  if (id === "otari" && key.trim().startsWith(OTARI_EU.prefix)) return OTARI_EU.baseUrl;
  if (id === "custom") return customBaseUrl.trim();
  return presetOf(id).baseUrl;
}
