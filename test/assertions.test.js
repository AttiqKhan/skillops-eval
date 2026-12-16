import { test } from "node:test";
import assert from "node:assert/strict";
import { runAssertion, validateAssertion, parseJsonLoose } from "../src/assertions.js";

const check = async (out, a) => (await runAssertion(out, a)).pass;

test("string assertions", async () => {
  assert.equal(await check("Hello World", { type: "contains", value: "World" }), true);
  assert.equal(await check("Hello World", { type: "contains", value: ["Hello", "Nope"] }), false);
  assert.equal(await check("Hello World", { type: "icontains", value: "world" }), true);
  assert.equal(await check("Hello World", { type: "not-contains", value: "Bye" }), true);
  assert.equal(await check("Hello World", { type: "not-icontains", value: ["HELLO"] }), false);
  assert.equal(await check("abc", { type: "contains-any", value: ["x", "b"] }), true);
  assert.equal(await check(" ok \n", { type: "equals", value: "ok" }), true);
  assert.equal(await check("  feat: x", { type: "starts-with", value: "feat" }), true);
});

test("regex, length and line assertions", async () => {
  assert.equal(await check("a\nfix(auth): y", { type: "regex", value: "^fix\\(auth\\)", flags: "m" }), true);
  assert.equal(await check("a\nfix(auth): y", { type: "regex", value: "^fix\\(auth\\)" }), false);
  assert.equal(await check("abc", { type: "not-regex", value: "\\d" }), true);
  assert.equal(await check("abcd", { type: "max-length", value: 3 }), false);
  assert.equal(await check("abcd", { type: "min-length", value: 3 }), true);
  assert.equal(await check("a\nb\nc", { type: "max-lines", value: 2 }), false);
});

test("json assertions accept fenced json", async () => {
  assert.deepEqual(parseJsonLoose('```json\n{"a":1}\n```'), { a: 1 });
  assert.equal(await check('{"a":1,"b":2}', { type: "json" }), true);
  assert.equal(await check("not json", { type: "json" }), false);
  assert.equal(await check('{"a":1}', { type: "json-keys", value: ["a", "b"] }), false);
});

test("llm-rubric uses the judge verdict", async () => {
  const judge = (pass) => ({ complete: async () => ({ text: JSON.stringify({ pass, reason: "r" }) }) });
  assert.equal((await runAssertion("x", { type: "llm-rubric", value: "y" }, { judge: judge(true), prompt: "p" })).pass, true);
  assert.equal((await runAssertion("x", { type: "llm-rubric", value: "y" }, { judge: judge(false), prompt: "p" })).pass, false);
  const garbled = { complete: async () => ({ text: "maybe" }) };
  assert.equal((await runAssertion("x", { type: "llm-rubric", value: "y" }, { judge: garbled })).pass, false);
  assert.equal((await runAssertion("x", { type: "llm-rubric", value: "y" })).pass, false);
});

test("validation rejects bad assertions", () => {
  assert.throws(() => validateAssertion({ type: "nope", value: 1 }, "w"), /unknown assertion type/);
  assert.throws(() => validateAssertion({ type: "contains" }, "w"), /needs a "value"/);
  assert.throws(() => validateAssertion({ type: "regex", value: "(" }, "w"));
  validateAssertion({ type: "json" }, "w");
});
