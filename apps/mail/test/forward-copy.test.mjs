import { test } from "node:test";
import assert from "node:assert/strict";
import { forwardCopy } from "../src/lib/forward-copy.ts";

const run = async (to, config, fail = false) => {
  const sent = [];
  await forwardCopy({ to, forward: async (t) => { if (fail) throw new Error("x"); sent.push(t); } }, config);
  return sent;
};
const map = JSON.stringify({ "support@a.com": "one@x.com", "@b.com": "two@x.com" });

test("exact address", async () => assert.deepEqual(await run("Support@A.com", map), ["one@x.com"]));
test("domain entry", async () => assert.deepEqual(await run("any@b.com", map), ["two@x.com"]));
test("unmapped", async () => assert.deepEqual(await run("other@a.com", map), []));
test("no config", async () => assert.deepEqual(await run("support@a.com", ""), []));
test("bad config or failed send does not throw", async () => {
  assert.deepEqual(await run("support@a.com", "{"), []);
  assert.deepEqual(await run("support@a.com", map, true), []);
});
