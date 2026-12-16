/**
 * Offline provider for demos and tests. `mock/echo` returns the user prompt.
 * `mock/skill-follower` returns the first ```example block from the active
 * skill when a skill is loaded, which lets the test suite tell "with skill"
 * from "no skill" without network access. In trigger tests it names the
 * first listed skill whose description shares a word with the request.
 */
export function mockProvider(model) {
  return {
    id: `mock/${model}`,
    async complete({ system, prompt }) {
      if (model === "echo") return { text: prompt, usage: { input: 0, output: 0 } };
      if (system.includes("reply with ONLY the name of the single skill")) {
        return { text: pickSkill(system, prompt), usage: { input: 0, output: 0 } };
      }
      if (system.startsWith("You grade an AI assistant")) {
        const rubric = prompt.match(/<rubric>\n([\s\S]*?)\n<\/rubric>/)?.[1] ?? "";
        const response = prompt.match(/<response>\n([\s\S]*?)\n<\/response>/)?.[1] ?? "";
        const word = rubric.match(/"([^"]+)"/)?.[1];
        const pass = word ? response.includes(word) : response.length > 0;
        return { text: JSON.stringify({ pass, reason: "mock judge" }), usage: { input: 0, output: 0 } };
      }
      const example = system.match(/(```|~~~)example\n([\s\S]*?)\n\1/);
      return { text: example ? example[2] : `I can help with: ${prompt}`, usage: { input: 0, output: 0 } };
    },
  };
}

function pickSkill(system, prompt) {
  const words = new Set(prompt.toLowerCase().match(/[a-z]{4,}/g) ?? []);
  for (const line of system.split("\n")) {
    const m = line.match(/^- ([^:]+): (.*)$/);
    if (!m) continue;
    const desc = m[2].toLowerCase().match(/[a-z]{4,}/g) ?? [];
    if (desc.some((w) => words.has(w))) return m[1];
  }
  return "NONE";
}
