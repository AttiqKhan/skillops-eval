import { GoogleGenAI } from "@google/genai";

export function googleProvider(model, opts = {}) {
  // The SDK retries 429/5xx itself; keep attempts and waits bounded so a
  // free-tier quota can't stall a CI job for long.
  const httpOptions = { timeout: 120_000, retryOptions: { attempts: 3, maxDelay: 20 } };
  const ai = new GoogleGenAI(opts.apiKey ? { apiKey: opts.apiKey, httpOptions } : { httpOptions });
  return {
    id: `google/${model}`,
    async complete({ system, prompt }) {
      const res = await ai.interactions.create({ model, system_instruction: system, input: prompt });
      return {
        text: res.output_text ?? "",
        usage: { input: res.usage?.total_input_tokens ?? 0, output: res.usage?.total_output_tokens ?? 0 },
      };
    },
  };
}
