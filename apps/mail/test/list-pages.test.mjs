/*
 * The public list pages: subscribing on /l/<list> (and from a form on another site), confirming on
 * /l/confirm/<token>, leaving on /u/<token> and by one-click. Confirmation emails go through a fake Send (the
 * TEST_SEND binding), never Cloudflare; each case reads the database.
 */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { webcrypto as crypto } from "node:crypto";
import { createFromReadableStream, encodeReply } from "react-server-dom-webpack/client.edge";
import { BASE, q, sha256, startWorker } from "./harness.mjs";

const SETTINGS_KEY = "k".repeat(64);
let mf, db, request;
const sent = []; // what the fake Send was given
let sendFails = false; // the fake Send answers as a delivery failure
const ADMIN = "session-pages-admin";
const CAMPAIGNER = "session-pages-campaigner";

before(async () => {
  const t = Date.now();
  ({ mf, db, request } = await startWorker(
    [
      `INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('ua', 'admin@alpha.test', 'Ada', 'x', 'admin', ${t});`,
      `INSERT INTO users (id, email, name, password_hash, role, can_campaign, created_at) VALUES ('uc', 'camp@alpha.test', 'Cam', 'x', 'member', 1, ${t});`,
      ...[
        [ADMIN, "ua"],
        [CAMPAIGNER, "uc"],
      ].map(([s, u]) => `INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (${q(sha256(s))}, '${u}', ${t + 3600e3}, ${t});`),
      `INSERT INTO senders (id, email, name, domain, status, created_at, updated_at) VALUES ('snd1', 'news@news.example.com', 'Example news', 'news.example.com', 'verified', ${t}, ${t});`,
      `INSERT INTO senders (id, email, name, domain, status, created_at, updated_at) VALUES ('snd2', 'other@news.example.com', '', 'news.example.com', 'pending', ${t}, ${t});`,
      `INSERT INTO lists (id, name, description, confirm, sender_id, created_at, updated_at) VALUES ('open', 'Open list', 'No confirmation', 0, 'snd1', ${t}, ${t});`,
      `INSERT INTO lists (id, name, description, confirm, sender_id, created_at, updated_at) VALUES ('conf', 'Confirmed list', 'Asks to confirm', 1, 'snd1', ${t}, ${t});`,
      `INSERT INTO lists (id, name, description, confirm, sender_id, created_at, updated_at) VALUES ('sib', 'Sibling list', '', 0, 'snd1', ${t}, ${t});`,
      `INSERT INTO lists (id, name, description, confirm, sender_id, created_at, updated_at) VALUES ('else', 'Elsewhere', '', 0, NULL, ${t}, ${t});`,
      `INSERT INTO lists (id, name, description, confirm, sender_id, created_at, updated_at) VALUES ('nosend', 'No sender', '', 1, NULL, ${t}, ${t});`,
      `INSERT INTO subscribers (id, email, first_name, created_at, updated_at) VALUES ('s-known', 'known@example.com', 'Known', ${t}, ${t});`,
      `INSERT INTO list_members (list_id, subscriber_id, status, source, joined_at, created_at, updated_at) VALUES ('conf', 's-known', 'subscribed', 'api', ${t}, ${t}, ${t});`,
    ].join("\n"),
    {
      bindings: { SETTINGS_KEY },
      serviceBindings: {
        TEST_SEND: async (req) => {
          if (sendFails) return Response.json({ ok: false, kind: "rejected", message: "refused" });
          sent.push(await req.json());
          return Response.json({ ok: true, providerId: `fake-${sent.length}` });
        },
      },
    },
  ));
});
after(() => mf?.dispose());

let ipCounter = 0;
/** Posts the subscribe form, from a fresh IP address unless one is given. */
function subscribe(list, fields, { ip, headers = {} } = {}) {
  return request(`/l/${list}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "CF-Connecting-IP": ip ?? `203.0.113.${++ipCounter}`, ...headers },
    body: new URLSearchParams(fields).toString(),
  });
}

const member = (email, list) =>
  db
    .prepare("SELECT s.id, s.language, s.first_name, lm.status, lm.source, lm.left_via, lm.left_at FROM subscribers s JOIN list_members lm ON lm.subscriber_id = s.id WHERE s.email = ? AND lm.list_id = ?")
    .bind(email, list)
    .first();
const count = async (sql, ...binds) => (await db.prepare(sql).bind(...binds).first()).n;
const linkIn = (mail) => mail.text.match(/https?:\/\/\S+\/l\/confirm\/\S+/)[0];
const pathOf = (url) => new URL(url).pathname;
/** Presses Confirm on the page the link opens (a POST to the same address). */
const confirmLink = (link) => request(pathOf(link), { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "" });
const requestOf = (email, list) => db.prepare("SELECT * FROM subscribe_requests WHERE email = ? AND list_id = ?").bind(email, list).first();

/* The signed links, made here as the Worker makes them (list-links.ts). */
const enc = new TextEncoder();
const b64url = (bytes) => Buffer.from(bytes).toString("base64url");
async function token(purpose, subscriberId, listId, campaignId = "") {
  const base = await crypto.subtle.importKey("raw", enc.encode(SETTINGS_KEY), "HKDF", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: enc.encode("gentlemail list links") },
    base,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign"],
  );
  const body = b64url(enc.encode([purpose, subscriberId, listId, campaignId].join(".")));
  return `${body}.${b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body))))}`;
}

async function call(name, args, session) {
  const multipart = new Response(await encodeReply(args));
  const res = await request(`/lists?__rsc&__rsc_action_id=${encodeURIComponent(`/src/app/actions/lists.ts#${name}`)}`, {
    method: "POST",
    headers: { Cookie: `kb_session=${session}`, Origin: BASE, "Content-Type": multipart.headers.get("content-type"), "x-rsc-data-only": "true" },
    body: await multipart.arrayBuffer(),
  });
  if (res.status !== 200) return { status: res.status };
  return (await createFromReadableStream(res.body, { serverConsumerManifest: { moduleMap: {}, serverModuleMap: {}, moduleLoading: null } })).actionResult;
}
const form = (fields) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  return f;
};

describe("subscribing", () => {
  test("a list without confirmation: subscribed at once, no email", async () => {
    const before = sent.length;
    const res = await subscribe("open", { email: "Ann@Example.com", first_name: "Ann", language: "fr" });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("Location"), "/l/open/thanks");
    const m = await member("ann@example.com", "open");
    assert.equal(m.status, "subscribed");
    assert.equal(m.source, "page");
    assert.equal(m.language, "fr");
    assert.equal(m.first_name, "Ann");
    assert.equal(sent.length, before);
  });

  test("a list with confirmation: only a request is kept, and exactly one email through the list's sender, in their language", async () => {
    const before = sent.length;
    const res = await subscribe("conf", { email: "bea@example.com", first_name: "Bea" }, { headers: { "Accept-Language": "fr-FR,fr;q=0.9" } });
    assert.equal(res.status, 303);
    // Nobody is created until they confirm.
    assert.equal(await count("SELECT COUNT(*) AS n FROM subscribers WHERE email = 'bea@example.com'"), 0);
    assert.equal((await requestOf("bea@example.com", "conf")).language, "fr");
    assert.equal(sent.length, before + 1);
    const mail = sent.at(-1);
    assert.equal(mail.to, "bea@example.com");
    assert.equal(mail.from.address, "news@news.example.com");
    assert.equal(mail.subject, "Confirmez votre abonnement à Confirmed list");
    assert.match(mail.text, /\/l\/confirm\//);
  });

  test("opening the link changes nothing (mail scanners open every link); pressing Confirm subscribes them", async () => {
    await subscribe("conf", { email: "cleo@example.com", language: "en", first_name: "Cleo" });
    const mail = sent.at(-1);
    assert.equal(mail.subject, "Confirm your subscription to Confirmed list");
    const opened = await request(pathOf(linkIn(mail)));
    assert.equal(opened.status, 200);
    assert.match(await opened.text(), /Confirm my subscription/);
    assert.equal(await member("cleo@example.com", "conf"), null, "opened, not confirmed");
    const res = await confirmLink(linkIn(mail));
    assert.equal(res.status, 200);
    assert.match(await res.text(), /You(&#x27;|')re subscribed/);
    const m = await member("cleo@example.com", "conf");
    assert.equal(m.status, "subscribed");
    assert.equal(m.first_name, "Cleo", "what they typed is applied once they confirm");
    // Opened or pressed again: already subscribed, still fine.
    assert.match(await (await request(pathOf(linkIn(mail)))).text(), /already subscribed/);
    assert.equal((await confirmLink(linkIn(mail))).status, 200);
  });

  test("the email never repeats what was typed on the form", async () => {
    await subscribe("conf", { email: "target@example.com", first_name: "Claim your prize at evil.example", last_name: "now" });
    const mail = sent.at(-1);
    assert.equal(mail.to, "target@example.com");
    assert.doesNotMatch(`${mail.subject} ${mail.text} ${mail.html}`, /prize|evil\.example/);
    assert.match(mail.text, /^Hello,/);
  });

  test("when the email can't be sent, nothing is saved", async () => {
    sendFails = true;
    try {
      assert.equal((await subscribe("conf", { email: "unsent@example.com" })).status, 303);
    } finally {
      sendFails = false;
    }
    assert.equal(await requestOf("unsent@example.com", "conf"), null);
    assert.equal(await count("SELECT COUNT(*) AS n FROM subscribers WHERE email = 'unsent@example.com'"), 0);
  });

  test("an address put on the do-not-send list, or bounced, after the email can't be confirmed", async () => {
    await subscribe("conf", { email: "later-blocked@example.com" });
    const link = linkIn(sent.at(-1));
    await db.prepare("INSERT INTO do_not_send (email, reason, created_at) VALUES ('later-blocked@example.com', 'complaint', 1)").run();
    assert.match(await (await confirmLink(link)).text(), /expired/);
    assert.equal(await member("later-blocked@example.com", "conf"), null);
    // Bounced on this list since.
    await db.prepare("INSERT INTO subscribers (id, email, created_at, updated_at) VALUES ('s-bnc', 'bnc@example.com', 1, 1)").run();
    await db.prepare("INSERT INTO list_members (list_id, subscriber_id, status, source, created_at, updated_at) VALUES ('conf', 's-bnc', 'unsubscribed', 'api', 1, 1)").run();
    await subscribe("conf", { email: "bnc@example.com" });
    const bounced = linkIn(sent.at(-1));
    await db.prepare("UPDATE list_members SET status = 'bounced' WHERE subscriber_id = 's-bnc'").run();
    assert.match(await (await confirmLink(bounced)).text(), /expired/);
    assert.equal((await member("bnc@example.com", "conf")).status, "bounced");
  });

  test("on a list without confirmation, someone only waiting (added as pending by an import or the API) is subscribed at once", async () => {
    await db.prepare("INSERT INTO subscribers (id, email, created_at, updated_at) VALUES ('s-wait', 'waiting@example.com', 1, 1)").run();
    await db.prepare("INSERT INTO list_members (list_id, subscriber_id, status, source, created_at, updated_at) VALUES ('open', 's-wait', 'pending', 'api', 1, 1)").run();
    const before = sent.length;
    await subscribe("open", { email: "waiting@example.com" });
    assert.equal((await member("waiting@example.com", "open")).status, "subscribed");
    assert.equal(sent.length, before);
  });

  test("without a way to send emails, the thank-you page doesn't tell someone who left to check their inbox", async () => {
    const html = await (await request("/l/else/thanks")).text();
    assert.match(html, /ask whoever runs the list/);
    assert.doesNotMatch(html, /check your inbox/);
  });

  test("a changed or wrong-purpose token changes nothing", async () => {
    await subscribe("conf", { email: "dora@example.com" });
    const link = pathOf(linkIn(sent.at(-1)));
    const tok = link.split("/").pop();
    const [body, sig] = tok.split(".");
    const flipped = `${body}.${sig.slice(0, -2)}${sig.at(-2) === "A" ? "B" : "A"}${sig.at(-1)}`;
    assert.equal((await request(`/l/confirm/${flipped}`, { method: "POST" })).status, 404);
    const r = await requestOf("dora@example.com", "conf");
    // An unsubscribe link can't confirm, and a confirm link can't unsubscribe.
    assert.equal((await request(`/l/confirm/${await token("unsubscribe", r.id, "conf")}`, { method: "POST" })).status, 404);
    assert.equal((await request(`/u/${tok}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" })).status, 404);
    // A link for another list.
    assert.equal((await request(`/l/confirm/${await token("confirm", r.id, "open")}`, { method: "POST" })).status, 200); // valid link, nothing waiting: "expired"
    assert.equal(await count("SELECT COUNT(*) AS n FROM subscribers WHERE email = 'dora@example.com'"), 0);
  });

  test("the same answer whether or not the address was already there, and no email to someone subscribed", async () => {
    const before = sent.length;
    const known = await subscribe("conf", { email: "known@example.com", first_name: "Changed" });
    const fresh = await subscribe("conf", { email: "fresh@example.com" });
    assert.equal(known.status, fresh.status);
    assert.equal(known.headers.get("Location"), fresh.headers.get("Location"));
    assert.equal(sent.length, before + 1); // only the new address
    // A stranger can't rewrite what's known about someone.
    assert.equal((await member("known@example.com", "conf")).first_name, "Known");
    const a = await (await request("/l/conf/thanks")).text();
    assert.match(a, /Check your inbox/);
  });

  test("an address on the do-not-send list gets no email and isn't added", async () => {
    await db.prepare("INSERT INTO do_not_send (email, reason, created_at) VALUES ('bounced@example.com', 'bounce', 1)").run();
    const before = sent.length;
    assert.equal((await subscribe("conf", { email: "bounced@example.com" })).status, 303);
    assert.equal(sent.length, before);
    assert.equal(await count("SELECT COUNT(*) AS n FROM subscribers WHERE email = 'bounced@example.com'"), 0);
  });

  test("a bad address comes back with an error and changes nothing", async () => {
    const res = await subscribe("open", { email: "not-an-address" });
    assert.equal(res.status, 400);
    assert.match(await res.text(), /Enter a valid email address/);
  });

  test("a list asking for confirmation without a sender isn't accepting subscriptions", async () => {
    assert.match(await (await request("/l/nosend")).text(), /accepting subscriptions yet/);
    const res = await subscribe("nosend", { email: "eve@example.com" });
    assert.match(await res.text(), /accepting subscriptions yet/);
    assert.equal(await member("eve@example.com", "nosend"), null);
    assert.equal((await request("/l/missing-list")).status, 404);
  });


  test("every post from an address counts, even one refused", async () => {
    for (let i = 0; i < 10; i++) assert.equal((await subscribe("open", { email: "not-an-address" }, { ip: "198.51.100.9" })).status, 400);
    assert.equal((await subscribe("open", { email: "fine@example.com" }, { ip: "198.51.100.9" })).status, 429);
    assert.equal(await member("fine@example.com", "open"), null);
  });

  test("the rate limit stops the eleventh try from one address in an hour", async () => {
    for (let i = 0; i < 10; i++) assert.equal((await subscribe("open", { email: `burst${i}@example.com` }, { ip: "198.51.100.7" })).status, 303, `try ${i + 1}`);
    const res = await subscribe("open", { email: "burst10@example.com" }, { ip: "198.51.100.7" });
    assert.equal(res.status, 429);
    assert.equal(await member("burst10@example.com", "open"), null);
    // Someone else isn't held back.
    assert.equal((await subscribe("open", { email: "burst11@example.com" }, { ip: "198.51.100.8" })).status, 303);
  });

  test("a form posted from another site is accepted (no Turnstile set up)", async () => {
    const res = await subscribe("open", { email: "embed@example.com" }, { headers: { Origin: "https://www.example.org", "Sec-Fetch-Site": "cross-site" } });
    assert.equal(res.status, 303);
    assert.equal((await member("embed@example.com", "open")).status, "subscribed");
  });
});

describe("leaving", () => {
  let id, oldLink;
  before(async () => {
    for (const list of ["open", "sib", "else"]) await subscribe(list, { email: "leaver@example.com" });
    await subscribe("conf", { email: "leaver@example.com" });
    oldLink = linkIn(sent.at(-1));
    await confirmLink(oldLink);
    id = (await member("leaver@example.com", "open")).id;
    for (const list of ["open", "sib", "else", "conf"]) assert.equal((await member("leaver@example.com", list)).status, "subscribed", list);
  });

  test("the page offers this list, or every list from its sender, and shows nobody else", async () => {
    const res = await request(`/u/${await token("unsubscribe", id, "open")}`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Leave Open list/);
    assert.match(html, /Leave every list from this sender/);
    assert.doesNotMatch(html, /ann@example\.com|known@example\.com/);
  });

  test("leaving one list leaves only it, at once, by link", async () => {
    const res = await request(`/u/${await token("unsubscribe", id, "open")}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "scope=list",
    });
    assert.equal(res.status, 200);
    assert.match(await res.text(), /left Open list/);
    const m = await member("leaver@example.com", "open");
    assert.equal(m.status, "unsubscribed");
    assert.equal(m.left_via, "link");
    assert.ok(m.left_at);
    assert.equal((await member("leaver@example.com", "sib")).status, "subscribed");
  });

  test("every list from this sender: all of them, and not a list from another sender", async () => {
    await request(`/u/${await token("unsubscribe", id, "sib")}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "scope=sender" });
    assert.equal((await member("leaver@example.com", "sib")).status, "unsubscribed");
    assert.equal((await member("leaver@example.com", "conf")).status, "unsubscribed");
    assert.equal((await member("leaver@example.com", "else")).status, "subscribed");
  });

  test("one-click (RFC 8058) works without cookies or a page, from anywhere, and answers 200", async () => {
    const res = await request(`/u/${await token("unsubscribe", id, "else", "camp1")}`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: "https://mail.example.net" },
      body: "List-Unsubscribe=One-Click",
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Set-Cookie"), null);
    const m = await member("leaver@example.com", "else");
    assert.equal(m.status, "unsubscribed");
    assert.equal(m.left_via, "header");
  });

  test("an import, the API or a hand-add can't put them back, nor can an old confirmation link", async () => {
    const r = await call("addSubscriberAction", [form({ list_id: "open", consent: "on", email: "leaver@example.com" })], CAMPAIGNER);
    assert.equal(r.ok, true);
    assert.equal((await member("leaver@example.com", "open")).status, "unsubscribed");
    assert.match(await (await confirmLink(oldLink)).text(), /expired/);
    assert.equal((await member("leaver@example.com", "conf")).status, "unsubscribed");
  });

  test("they come back only by subscribing again and confirming, even on a list without confirmation", async () => {
    const before = sent.length;
    await subscribe("open", { email: "leaver@example.com" });
    assert.equal((await member("leaver@example.com", "open")).status, "unsubscribed");
    assert.equal(sent.length, before + 1);
    await confirmLink(linkIn(sent.at(-1)));
    const m = await member("leaver@example.com", "open");
    assert.equal(m.status, "subscribed");
    assert.equal(m.left_via, null);
  });

  test("the language they choose on the page is kept", async () => {
    await request(`/u/${await token("unsubscribe", id, "open")}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "intent=language&language=fr" });
    assert.equal((await member("leaver@example.com", "open")).language, "fr");
    assert.match(await (await request(`/u/${await token("unsubscribe", id, "open")}`)).text(), /Quitter Open list/);
  });
});

describe("erased people", () => {
  test("someone erased who subscribes and confirms again is subscribed, and the erasure is cleared", async () => {
    await subscribe("open", { email: "gone@example.com" });
    const { id } = await member("gone@example.com", "open");
    assert.equal((await call("eraseSubscriberAction", ["open", id, "gone@example.com"], CAMPAIGNER)).ok, true);
    assert.equal(await count("SELECT COUNT(*) AS n FROM erased_subscribers"), 1);
    const before = sent.length;
    // A stranger typing their address, with a name: an email goes to the address, and nothing comes back into the database.
    await subscribe("open", { email: "gone@example.com", first_name: "Spam" });
    assert.equal(sent.length, before + 1); // erased: they confirm first, even here
    assert.equal(await count("SELECT COUNT(*) AS n FROM subscribers WHERE email = 'gone@example.com'"), 0);
    // Not confirmed yet: an import still can't touch them.
    await call("addSubscriberAction", [form({ list_id: "open", consent: "on", email: "gone@example.com" })], CAMPAIGNER);
    assert.equal(await count("SELECT COUNT(*) AS n FROM subscribers WHERE email = 'gone@example.com'"), 0);
    // Opening the link (a scanner) doesn't undo the erasure; pressing Confirm does.
    await request(pathOf(linkIn(sent.at(-1))));
    assert.equal(await count("SELECT COUNT(*) AS n FROM erased_subscribers"), 1);
    await confirmLink(linkIn(sent.at(-1)));
    assert.equal((await member("gone@example.com", "open")).status, "subscribed");
    assert.equal(await count("SELECT COUNT(*) AS n FROM erased_subscribers"), 0);
  });
});

describe("erasing", () => {
  test("erasing someone withdraws a confirmation link waiting for them", async () => {
    await subscribe("open", { email: "twice@example.com" });
    const { id } = await member("twice@example.com", "open");
    await subscribe("conf", { email: "twice@example.com" });
    const link = linkIn(sent.at(-1));
    assert.equal((await call("eraseSubscriberAction", ["open", id, "twice@example.com"], CAMPAIGNER)).ok, true);
    assert.equal(await requestOf("twice@example.com", "conf"), null);
    assert.match(await (await confirmLink(link)).text(), /expired/);
    assert.equal(await count("SELECT COUNT(*) AS n FROM subscribers WHERE email = 'twice@example.com'"), 0);
  });
});

describe("access", () => {
  test("a signed-out visitor sees the list's page and nothing else", async () => {
    const html = await (await request("/l/conf")).text();
    assert.match(html, /Confirmed list/);
    assert.doesNotMatch(html, /known@example|bea@example|cleo@example|ann@example/);
    assert.equal((await request("/lists/conf")).status, 303);
    assert.equal((await request(`/u/not-a-token`)).status, 404);
  });

  test("only admins choose a list's sender; the database is unchanged for others", async () => {
    const r = await call("updateListAction", [form({ id: "else", name: "Elsewhere", sender_id: "snd1" })], CAMPAIGNER);
    assert.equal(r.ok, false);
    assert.equal((await db.prepare("SELECT sender_id FROM lists WHERE id = 'else'").first()).sender_id, null);
    // Saving without the field keeps the sender.
    assert.equal((await call("updateListAction", [form({ id: "conf", name: "Confirmed list", confirm: "on" })], CAMPAIGNER)).ok, true);
    assert.equal((await db.prepare("SELECT sender_id FROM lists WHERE id = 'conf'").first()).sender_id, "snd1");
    // Admins: a verified sender only.
    assert.equal((await call("updateListAction", [form({ id: "else", name: "Elsewhere", sender_id: "snd2" })], ADMIN)).ok, false);
    assert.equal((await call("updateListAction", [form({ id: "else", name: "Elsewhere", sender_id: "snd1" })], ADMIN)).ok, true);
    assert.equal((await db.prepare("SELECT sender_id FROM lists WHERE id = 'else'").first()).sender_id, "snd1");
    assert.equal((await call("updateListAction", [form({ id: "else", name: "Elsewhere", sender_id: "none" })], ADMIN)).ok, true);
    assert.equal((await db.prepare("SELECT sender_id FROM lists WHERE id = 'else'").first()).sender_id, null);
  });

  test("admins see the subscribe page's link and form on the list page", async () => {
    const html = await (await request("/lists/conf", { headers: { Cookie: `kb_session=${ADMIN}` } })).text();
    assert.match(html, /http:\/\/gentlemail\.test\/l\/conf/);
    assert.match(html, /Form for your site/);
    const closed = await (await request("/lists/nosend", { headers: { Cookie: `kb_session=${ADMIN}` } })).text();
    assert.match(closed, /Not accepting subscriptions yet/);
  });
});

describe("with Turnstile", () => {
  let tf;
  before(async () => {
    const t = Date.now();
    tf = await startWorker(`INSERT INTO lists (id, name, description, confirm, created_at, updated_at) VALUES ('open', 'Open list', '', 0, ${t}, ${t});`, {
      bindings: { SETTINGS_KEY, TURNSTILE_SITE_KEY: "1x00000000000000000000AA", TURNSTILE_SECRET_KEY: "secret" },
      outbound: async (req) => {
        const body = await req.formData();
        return Response.json({ success: body.get("response") === "good" && body.get("secret") === "secret" });
      },
    });
  });
  after(() => tf?.mf.dispose());
  const post = (fields) =>
    tf.request("/l/open", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "CF-Connecting-IP": "192.0.2.1" }, body: new URLSearchParams(fields).toString() });
  const status = async (email) => (await tf.db.prepare("SELECT lm.status FROM subscribers s JOIN list_members lm ON lm.subscriber_id = s.id WHERE s.email = ?").bind(email).first())?.status ?? null;

  test("the page allows Turnstile's script", async () => {
    const res = await tf.request("/l/open");
    assert.match(res.headers.get("Content-Security-Policy"), /script-src [^;]*https:\/\/challenges\.cloudflare\.com/);
  });

  test("a form from another site, without the challenge, gets one more step here; nothing is saved", async () => {
    const res = await post({ email: "t1@example.com" });
    assert.equal(res.status, 200);
    assert.match(await res.text(), /One more step/);
    assert.equal(await status("t1@example.com"), null);
  });

  test("a failed challenge is refused; a solved one subscribes", async () => {
    assert.equal((await post({ email: "t2@example.com", "cf-turnstile-response": "bad" })).status, 400);
    assert.equal(await status("t2@example.com"), null);
    assert.equal((await post({ email: "t2@example.com", "cf-turnstile-response": "good" })).status, 303);
    assert.equal(await status("t2@example.com"), "subscribed");
  });
});
