import Anthropic from "@anthropic-ai/sdk";

export function anthropicProvider(model, opts = {}) {
  const client = new Anthropic({ apiKey: opts.apiKey || undefined, maxRetries: 4 });
  return {
    id: `anthropic/${model}`,
    async complete({ system, prompt }) {
      const params = {
        model,
        max_tokens: opts.maxTokens ?? 16000,
        system,
        messages: [{ role: "user", content: prompt }],
      };
      if (opts.effort) params.output_config = { effort: opts.effort };
      // No server-side fallbacks on purpose: an eval must measure the model it names.
      const res = await client.messages.create(params);
      if (res.stop_reason === "refusal") {
        return { text: "", refused: true, usage: usageOf(res) };
      }
      const text = res.content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("");
      return { text, usage: usageOf(res) };
    },
  };
}

function usageOf(res) {
  return { input: res.usage?.input_tokens ?? 0, output: res.usage?.output_tokens ?? 0 };
}
