import assert from "node:assert/strict";
import test from "node:test";
import pages from "./public/_worker.js";

test("Pages forwards the original login request and returns the session redirect", async () => {
  const origin = "https://mail.example.test";
  const request = new Request(origin + "/login?next=/inbox", {
    method: "POST",
    headers: { Origin: origin, Cookie: "locale=en" },
    body: new URLSearchParams({ email: "user@example.test" }),
  });
  const response = await pages.fetch(request, {
    MAIL: {
      async fetch(incoming) {
        assert.equal(incoming.url, request.url);
        assert.equal(incoming.headers.get("Origin"), origin);
        assert.equal(incoming.headers.get("Cookie"), "locale=en");
        assert.equal(incoming.method, "POST");
        assert.equal((await incoming.formData()).get("email"), "user@example.test");
        return new Response(null, { status: 303, headers: { Location: "/inbox", "Set-Cookie": "test=1; HttpOnly" } });
      },
    },
  });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("Location"), "/inbox");
  assert.equal(response.headers.get("Set-Cookie"), "test=1; HttpOnly");
});

test("an unbound Pages preview cannot fall back to a production server", async () => {
  const response = await pages.fetch(new Request("https://preview.example.test/"), {});
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});
