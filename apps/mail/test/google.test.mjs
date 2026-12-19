import assert from "node:assert/strict";
import { test } from "node:test";
import { Response as WorkerResponse } from "miniflare";
import { startWorker, BASE } from "./harness.mjs";

test("Google sign-in requires state, a verified matching email and any configured second factor", async (t) => {
  let profile = { email: "MEMBER@example.org", email_verified: true };
  let exchanges = 0;
  const { request, mf, db } = await startWorker(
    "INSERT INTO users (id,email,name,password_hash,created_at) VALUES('u','member@example.org','User','x',1);",
    {
      bindings: { GOOGLE_CLIENT_ID: "test-client", GOOGLE_CLIENT_SECRET: "test-secret" },
      outbound: async (req) => {
        if (req.url === "https://oauth2.googleapis.com/token") {
          exchanges++;
          const data = new URLSearchParams(await req.text());
          assert.equal(data.get("redirect_uri"), BASE + "/login/google/callback");
          assert.ok(data.get("code_verifier"));
          return WorkerResponse.json({ access_token: "mock" });
        }
        assert.equal(req.url, "https://openidconnect.googleapis.com/v1/userinfo");
        assert.equal(req.headers.get("Authorization"), "Bearer mock");
        return WorkerResponse.json(profile);
      },
    },
  );
  t.after(() => mf.dispose());
  assert.match(await (await request("/login")).text(), /Continue with Google/);
  const flow = async (valid = true) => {
    const r = await request("/login/google?next=%2Faccount%2Fsecurity");
    const url = new URL(r.headers.get("location"));
    assert.equal(url.origin, "https://accounts.google.com");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    const state = valid ? url.searchParams.get("state") : "bad";
    return request("/login/google/callback?code=abc&state=" + state, {
      headers: { Cookie: r.headers.get("set-cookie").split(";")[0] },
    });
  };
  assert.equal((await flow(false)).headers.get("location"), "/login?err=google_failed");
  assert.equal(exchanges, 0);
  const ok = await flow();
  assert.equal(ok.headers.get("location"), "/account/security");
  assert.match(ok.headers.get("set-cookie"), /kb_session/);
  profile.email_verified = false;
  assert.equal((await flow()).headers.get("location"), "/login?err=google_failed");
  profile = { email: "absent@example.org", email_verified: true };
  assert.equal((await flow()).headers.get("location"), "/login?err=google_failed");
  profile.email = "member@example.org";
  await db.prepare("UPDATE users SET mfa_enabled_at=1").run();
  assert.equal((await flow()).headers.get("location"), "/login/verify");
  assert.equal(await db.prepare("SELECT count(*) AS n FROM sessions").first("n"), 1);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM users").first("n"), 1);
});
