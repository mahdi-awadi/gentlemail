import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createFromReadableStream, encodeReply } from "react-server-dom-webpack/client.edge";
import { BASE, q, sha256, startWorker } from "./harness.mjs";
const ADMIN = "session-route-admin",
  MEMBER = "session-route-member",
  KEY = "gm_route_test_key";
let mf, db, request;
const t = Date.now();
const seed = [
  ...[
    ["u1", "admin", ADMIN],
    ["u2", "member", MEMBER],
  ].flatMap(([id, role, session]) => [
    `INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('${id}', '${id}@alpha.test', 'U', 'x', '${role}', ${t});`,
    `INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (${q(sha256(session))}, '${id}', ${t + 3600e3}, ${t});`,
  ]),
  `INSERT INTO domains (id, name, active, created_at) VALUES ('d1', 'alpha.test', 1, ${t});`,
  ...["sales", "cf"].map(
    (n) =>
      `INSERT INTO mailboxes (id, address, display_name, signature, active, created_at) VALUES ('${n}', '${n}@alpha.test', 'Box ${n}', '', 1, ${t});`,
  ),
  `INSERT INTO mailbox_members (mailbox_id, user_id) VALUES ('sales', 'u2');`,
  `INSERT INTO api_keys (id, name, prefix, key_hash, scopes, created_at) VALUES ('k1', 'k1', 'gm_test', ${q(sha256(KEY))}, '', ${t});`,
  ...["sales", "cf"].map(
    (n) =>
      `INSERT INTO api_key_grants (key_id, target_type, target_id, can_read, can_organize, can_send) VALUES ('k1', 'mailbox', '${n}', 1, 0, 1);`,
  ),
].join("\n");
async function call(file, name, args, session = ADMIN) {
  const multipart = new Response(await encodeReply(args));
  const res = await request(
    `/account/security?__rsc&__rsc_action_id=${encodeURIComponent(`/src/app/actions/${file}.ts#${name}`)}`,
    {
      method: "POST",
      headers: {
        ...(session && { Cookie: `kb_session=${session}` }),
        Origin: BASE,
        "Content-Type": multipart.headers.get("content-type"),
        "x-rsc-data-only": "true",
      },
      body: await multipart.arrayBuffer(),
    },
  );
  if (res.status !== 200) return { status: res.status };
  return (
    await createFromReadableStream(res.body, {
      serverConsumerManifest: { moduleMap: {}, serverModuleMap: {}, moduleLoading: null },
    })
  ).actionResult;
}
const form = (fields) => Object.entries(fields).reduce((f, [k, v]) => (f.append(k, v), f), new FormData());
const page = async (path, session = ADMIN) => (await request(path, { headers: { Cookie: `kb_session=${session}` } })).text();

before(async () => {
  ({ mf, db, request } = await startWorker(seed));
});
after(() => mf?.dispose());
describe("a mailbox's settings, in tabs", () => {
  const status = async (path, session) =>
    (await request(path, { headers: session ? { Cookie: `kb_session=${session}` } : {} })).status;
  const html = async (path, session) => (await page(path, session)).replace(/<script[\s\S]*?<\/script>/g, "");

  test("in Admin, each tab has its own address and marks itself open; only admins get them", async () => {
    for (const [tab, shown] of [
      ["", "Delete mailbox"],
      ["/signature", "Save signature"],
      ["/access", "Who can use this mailbox"],
    ]) {
      const path = `/admin/mailboxes/sales${tab}`;
      const body = await html(path);
      assert.ok(body.includes(shown), path);
      assert.match(body, new RegExp(`href="${path}" aria-current="page"`), path);
      assert.equal(await status(path, MEMBER), 403, path);
      assert.equal(await status(path, null), 303, path);
      assert.equal(await status(`/admin/mailboxes/nope${tab}`, ADMIN), 404, path);
    }
  });

  test("the people who use it have theirs, not another mailbox's, and only admins a link to Admin's", async () => {
    for (const [tab, shown] of [
      ["", "Sender name"],
      ["/blocked", "Nobody blocked."],
      ["/trusted", "Nobody trusted yet."],
    ]) {
      const body = await html(`/mb/sales/settings${tab}`, MEMBER);
      assert.ok(body.includes(shown), tab);
      assert.ok(!body.includes("/admin/mailboxes/sales"), tab);
      assert.equal(await status(`/mb/cf/settings${tab}`, MEMBER), 403, tab);
      assert.equal(await status(`/mb/sales/settings${tab}`, null), 303, tab);
    }
    assert.ok((await html("/mb/sales/settings")).includes("/admin/mailboxes/sales/access"));
  });

  test("saving one tab leaves the others' settings alone", async () => {
    const row = () => db.prepare("SELECT display_name, signature, active FROM mailboxes WHERE id = 'cf'").first();
    const save = (fields) => call("admin", "updateMailbox", [form({ id: "cf", ...fields })]);
    assert.equal((await save({ part: "signature", signature_fields: "1", signature_html: "<p>Bye</p>" })).ok, true);
    assert.deepEqual(await row(), { display_name: "Box cf", signature: "Bye", active: 1 });
    assert.equal((await save({ display_name: "Renamed" })).ok, true); // the switch, off
    assert.deepEqual(await row(), { display_name: "Renamed", signature: "Bye", active: 0 });
    await save({ part: "signature", signature_fields: "1", signature_html: "" });
    assert.equal((await row()).active, 0);
    await db.prepare("UPDATE mailboxes SET display_name = 'Box cf', active = 1 WHERE id = 'cf'").run();
  });
});

const blocked = async () => (await db.prepare("SELECT email, reason, detail FROM do_not_send ORDER BY email").all()).results;
describe("the do-not-send list", () => {
  test("admins add an address by hand, see it, search it, and remove it", async () => {
    const r = await call(
      "senders",
      "blockAddressAction",
      [form({ email: " Someone@Example.org ", detail: "asked us by phone" })],
      ADMIN,
      "/campaigns/settings/do-not-send",
    );
    assert.equal(r.ok, true, r.error);
    assert.deepEqual(await blocked(), [{ email: "someone@example.org", reason: "manual", detail: "asked us by phone" }]);
    assert.equal(
      (await call("senders", "blockAddressAction", [form({ email: "someone@example.org" })])).ok,
      false,
      "already on it",
    );
    assert.equal((await call("senders", "blockAddressAction", [form({ email: "nope" })])).ok, false);

    let html = await page("/campaigns/settings/do-not-send");
    assert.ok(html.includes("someone@example.org") && html.includes("Added by hand") && html.includes("asked us by phone"));
    assert.ok((await page("/campaigns/settings/do-not-send?q=someone")).includes("someone@example.org"));
    assert.ok(!(await page("/campaigns/settings/do-not-send?q=nobody")).includes("someone@example.org"));

    assert.equal((await call("senders", "unblockAddressAction", ["someone@example.org"])).ok, true);
    assert.deepEqual(await blocked(), []);
    html = await page("/campaigns/settings/do-not-send");
    assert.ok(html.includes("Nobody is on the list."));
  });

  test("a long list is shown a page at a time", async () => {
    await db.batch(
      Array.from({ length: 60 }, (_, i) =>
        db
          .prepare("INSERT INTO do_not_send (email, reason, detail, created_at) VALUES (?, 'bounce', '', ?)")
          .bind(`p${String(i).padStart(2, "0")}@example.org`, 1000 + i),
      ),
    );
    const first = await page("/campaigns/settings/do-not-send");
    assert.ok(first.includes("p59@example.org") && !first.includes("p00@example.org"));
    assert.ok(first.includes('aria-label="Page 2"'));
    const second = await page("/campaigns/settings/do-not-send?page=2");
    assert.ok(second.includes("p00@example.org") && !second.includes("p59@example.org"));
  });
});

test("domain administration is scoped, including direct actions and newly created accounts", async () => {
  const delegate = "delegate";
  const action = (name, fields, session = delegate) => call("admin", name, [form(fields)], session);
  const create = (fields) => action("createUserAction", { name: "A", password: "long-password", ...fields });
  await db.prepare("INSERT INTO domains(id,name,active,created_at) VALUES('beta','beta.test',1,1)").run();
  assert.equal(
    (
      await action(
        "createUserAction",
        { name: "Delegate", email: "a@example.org", password: "long-password", role: "domain", managed_domain_id: "d1" },
        ADMIN,
      )
    ).ok,
    true,
  );
  const id = await db.prepare("SELECT id FROM users WHERE email='a@example.org'").first("id");
  await db
    .prepare("INSERT INTO sessions VALUES (?,?,?,?)")
    .bind(sha256(delegate), id, t + 3600e3, t)
    .run();
  const get = (path) => request(path, { headers: { Cookie: "kb_session=" + delegate } });
  assert.equal((await action("createMailbox", { local: "other", domain: "beta.test" }, ADMIN)).ok, true);
  const other = await db.prepare("SELECT id FROM mailboxes WHERE address='other@beta.test'").first("id");
  assert.equal((await get("/admin/users")).status, 403);
  assert.equal((await get("/mb/cf/inbox")).status, 200);
  assert.equal((await get("/mb/" + other + "/inbox")).status, 403);
  const html = await (await get("/domain")).text();
  assert.match(html, /cf@alpha.test/);
  assert.doesNotMatch(html, /other@beta.test/);
  assert.equal((await action("createMailbox", { local: "x", domain: "beta.test" })).ok, false);
  assert.equal((await action("updateMailbox", { id: other, display_name: "X" })).ok, false);
  assert.equal((await call("admin", "deleteMailbox", [other, "other@beta.test"], delegate)).ok, false);
  assert.equal((await action("setMailboxMembers", { id: other, members: "u2" })).ok, false);
  assert.equal((await action("setMailboxMembers", { id: "cf", members: "u1" })).ok, false);
  assert.equal((await action("setMailboxMembers", { id: "cf", members: "u2" })).ok, true);
  assert.equal((await create({ address: "a@beta.test" })).ok, false);
  assert.equal((await create({ role: "admin", address: "a@alpha.test" })).ok, false);
  assert.equal((await create({ mailboxes: other, address: "a@alpha.test" })).ok, false);
  assert.equal((await create({ address: "a@alpha.test", password: "" })).ok, false);
  assert.equal((await create({ address: "a@alpha.test" })).ok, true);
  assert.equal((await action("updateMailbox", { id: "cf", display_name: "Domain mailbox", active: "1" })).ok, true);
  assert.equal(
    await db.prepare("SELECT COUNT(*) AS n FROM mailboxes WHERE address='other@beta.test' AND display_name='other'").first("n"),
    1,
  );
  const login = await request("/login", {
    method: "POST",
    headers: { Origin: BASE },
    body: new URLSearchParams({ email: "a@alpha.test", password: "long-password" }),
  });
  assert.equal(login.status, 303);
  assert.match(login.headers.get("Set-Cookie"), /kb_session/);
  assert.equal(await db.prepare("SELECT count(*) AS n FROM effective_members WHERE user_id=?").bind(id).first("n"), 3);
  assert.equal(
    (await action("updateUserAction", { id, name: "Delegate", email: "a@example.org", role: "member" }, ADMIN)).ok,
    true,
  );
  assert.equal((await get("/mb/cf/inbox")).status, 403);
  assert.equal((await create({ address: "x@alpha.test" })).ok, false);
});

test("separate email permits an automatically generated password", async () => {
  const result = await call("admin", "createUserAction", [
    form({ name: "Invite", email: "invite@example.org", address: "invite@alpha.test" }),
  ]);
  assert.equal(result.ok, true, result.error);
  const row = await db.prepare("SELECT password_hash FROM users WHERE email='invite@example.org'").first();
  assert.match(row.password_hash, /^pbkdf2\$/);
});

test("members can change only their own password using the current password", async () => {
  const created = await call("admin", "createUserAction", [
    form({ name: "Password test", email: "pw@example.org", password: "long-password" }),
  ]);
  assert.equal(created.ok, true);
  const login = (password) =>
    request("/login", {
      method: "POST",
      headers: { Origin: BASE },
      body: new URLSearchParams({ email: "pw@example.org", password }),
    });
  const res = await login("long-password");
  const token = res.headers.get("set-cookie").match(/kb_session=([^;]+)/)[1];
  const change = (current) =>
    call("security", "changePassword", [form({ current, password: "my-new-password", id: "u1" })], token);
  assert.equal((await change("wrong")).ok, false);
  assert.equal((await change("long-password")).ok, true);
  assert.equal((await login("long-password")).status, 401);
  assert.equal((await login("my-new-password")).status, 303);
  assert.equal(await db.prepare("SELECT password_hash FROM users WHERE id='u1'").first("password_hash"), "x");
});

test("a signed-out request and an ordinary member cannot manage mailboxes", async () => {
  for (const session of [null, MEMBER]) {
    const result = await call("admin", "createMailbox", [form({ local: "forbidden", domain: "alpha.test" })], session);
    assert.ok(!result.ok);
    assert.equal(await db.prepare("SELECT 1 FROM mailboxes WHERE address='forbidden@alpha.test'").first(), null);
  }
});
