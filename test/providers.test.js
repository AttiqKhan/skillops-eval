// Runs each provider through its real SDK against a local fake API server,
// to check request shape and response parsing without network or keys.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

let srv;
let base;
const seen = [];
const replies = {
  "/v1/messages": (body) => ({
    id: "msg_1", type: "message", role: "assistant", model: body.model,
    content: [{ type: "text", text: body.system.includes("REFUSE") ? "" : "claude says hi" }],
    stop_reason: body.system.includes("REFUSE") ? "refusal" : "end_turn",
    usage: { input_tokens: 11, output_tokens: 3 },
  }),
  "/v1/chat/completions": (body) => ({
    id: "c1", object: "chat.completion", model: body.model, created: 0,
    choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "gpt says hi", refusal: null } }],
    usage: { prompt_tokens: 7, completion_tokens: 2, total_tokens: 9 },
  }),
  "/v1/interactions": () => ({
    id: "i1", status: "completed",
    steps: [{ type: "model_output", content: [{ type: "text", text: "gemini says hi" }] }],
    usage: { total_input_tokens: 5, total_output_tokens: 4 },
  }),
};

before(async () => {
  srv = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const path = req.url.split("?")[0];
      const body = JSON.parse(raw || "{}");
      seen.push({ path, body, headers: req.headers });
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(replies[path] ? replies[path](body) : { error: "unknown path " + path }));
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${srv.address().port}`;
  process.env.ANTHROPIC_BASE_URL = base;
  process.env.GOOGLE_GEMINI_BASE_URL = base;
});
after(() => srv.close());

const last = (path) => seen.filter((s) => s.path === path).at(-1);

test("anthropic provider", async () => {
  const { createProvider } = await import("../src/providers/index.js");
  const { provider } = createProvider("anthropic/claude-opus-5-5", { ANTHROPIC_API_KEY: "test-key" }, { effort: "low" });
  const res = await provider.complete({ system: "SYS", prompt: "hello" });
  assert.equal(res.text, "claude says hi");
  assert.deepEqual(res.usage, { input: 11, output: 3 });
  const req = last("/v1/messages");
  // SDK 1.x sends the key as a bearer token; older versions used x-api-key.
  assert.ok(req.headers["x-api-key"] === "test-key" || req.headers.authorization === "Bearer test-key");
  assert.equal(req.body.model, "claude-opus-5-5");
  assert.equal(req.body.system, "SYS");
  assert.deepEqual(req.body.messages, [{ role: "user", content: "hello" }]);
  assert.deepEqual(req.body.output_config, { effort: "low" });
  assert.equal(req.body.fallbacks, undefined);

  const refused = await provider.complete({ system: "REFUSE", prompt: "x" });
  assert.equal(refused.refused, true);
});

test("openai provider (any OpenAI-compatible base URL)", async () => {
  const { createProvider } = await import("../src/providers/index.js");
  const { provider } = createProvider("openai/some-model", { OPENAI_API_KEY: "ok", OPENAI_BASE_URL: `${base}/v1` });
  const res = await provider.complete({ system: "SYS", prompt: "hello" });
  assert.equal(res.text, "gpt says hi");
  assert.deepEqual(res.usage, { input: 7, output: 2 });
  const req = last("/v1/chat/completions");
  assert.equal(req.headers.authorization, "Bearer ok");
  assert.equal(req.body.model, "some-model");
  assert.deepEqual(req.body.messages, [{ role: "system", content: "SYS" }, { role: "user", content: "hello" }]);
});

test("google provider", async () => {
  const { createProvider } = await import("../src/providers/index.js");
  const { provider } = createProvider("google/gemini-model", { GEMINI_API_KEY: "gk" });
  const res = await provider.complete({ system: "SYS", prompt: "hello" });
  assert.equal(res.text, "gemini says hi");
  assert.deepEqual(res.usage, { input: 5, output: 4 });
  const req = last("/v1/interactions");
  assert.equal(req.headers["x-goog-api-key"], "gk");
  assert.deepEqual(req.body, { model: "gemini-model", system_instruction: "SYS", input: "hello" });
});
