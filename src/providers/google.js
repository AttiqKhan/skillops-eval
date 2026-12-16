import { GoogleGenAI } from "@google/genai";

export function googleProvider(model, opts = {}) {
  const ai = new GoogleGenAI(opts.apiKey ? { apiKey: opts.apiKey } : {});
  return {
    id: `google/${model}`,
    async complete({ system, prompt }) {
      const res = await withRetry(() =>
        ai.interactions.create({ model, system_instruction: system, input: prompt }),
      );
      return {
        text: res.output_text ?? "",
        usage: { input: res.usage?.total_input_tokens ?? 0, output: res.usage?.total_output_tokens ?? 0 },
      };
    },
  };
}

async function withRetry(fn, attempts = 4) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (err) {
      const status = err?.status ?? err?.code;
      const retriable = status === 429 || (status >= 500 && status < 600);
      if (!retriable || i >= attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
}
