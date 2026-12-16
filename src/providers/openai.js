import OpenAI from "openai";

/**
 * OpenAI Chat Completions. Works with any OpenAI-compatible endpoint
 * (OpenRouter, vLLM, Ollama, Azure-compatible gateways) through `baseURL`
 * or the OPENAI_BASE_URL environment variable.
 */
export function openaiProvider(model, opts = {}) {
  const client = new OpenAI({
    apiKey: opts.apiKey || undefined,
    baseURL: opts.baseURL || undefined,
    maxRetries: 4,
  });
  return {
    id: `openai/${model}`,
    async complete({ system, prompt }) {
      const res = await client.chat.completions.create({
        model,
        messages: [
          { role: "system", content: system },
          { role: "user", content: prompt },
        ],
      });
      const choice = res.choices?.[0];
      return {
        text: choice?.message?.content ?? "",
        refused: Boolean(choice?.message?.refusal),
        usage: { input: res.usage?.prompt_tokens ?? 0, output: res.usage?.completion_tokens ?? 0 },
      };
    },
  };
}
