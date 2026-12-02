import { test } from "node:test";
import assert from "node:assert/strict";
import { scrubQuery, parsePrivateWords, tooThin } from "../lib/scrub.mjs";

test("plain query passes through", () => {
  assert.deepEqual(scrubQuery("lease notice period uk"), { query: "lease notice period uk", removed: [] });
});
test("email is removed", () => {
  const r = scrubQuery("reply from jane.doe@example.com about invoice");
  assert.equal(r.query, "reply from about invoice");
  assert.deepEqual(r.removed, ["email"]);
});
test("tokens and long secrets are removed", () => {
  const r = scrubQuery("why does ghp_abcdefghijklmnop1234 fail");
  assert.ok(!r.query.includes("ghp_"));
  assert.ok(r.removed.includes("token"));
});
test("file paths are removed", () => {
  const r = scrubQuery("error in /Users/aravinth/CascadeProjects/app/main.ts line 4");
  assert.equal(r.query, "error in line 4");
  assert.deepEqual(r.removed, ["path"]);
});
test("phone numbers are removed but versions and years stay", () => {
  const r = scrubQuery("call +44 20 7946 0958 about node 24.16 release 2026");
  assert.ok(!r.query.includes("7946"));
  assert.ok(r.query.includes("24.16") && r.query.includes("2026"));
});
test("private words are removed, whole words only, any case", () => {
  const words = parsePrivateWords("# my list\nAcme Corp\nRavi\n");
  const r = scrubQuery("acme corp holiday policy for ravi and Ravindra", words);
  assert.equal(r.query, "holiday policy for and Ravindra");
  assert.deepEqual(r.removed, ["private-word"]);
});
test("too thin after scrubbing", () => {
  assert.equal(tooThin("jane.doe@example.com", ""), true);
  assert.equal(tooThin("rust borrow checker error E0502", "rust borrow checker error E0502"), false);
});
