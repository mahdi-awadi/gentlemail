/*
 * Opens (PRD 16, item 28): off unless a campaign turns them on. Then each email loads its header image (or an
 * invisible 1×1 image) from /o/<token>, an address of its own, and the first load is recorded on that person's row.
 * The engine runs here against the Worker's database with a fake Send and tokens signed as the Worker signs them;
 * /o/ itself is the Worker's. A wrong token still gets an image and records nothing.
 */
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { createFromReadableStream, encodeReply } from "react-server-dom-webpack/client.edge";
import { BASE, q, sha256, startWorker } from "./harness.mjs";
import { runBatch, startCampaign } from "../src/lib/campaign-engine.ts";
import { listTracksOpens } from "../src/lib/campaign-opens.ts";
import { renderCampaign } from "../src/lib/campaign-render.ts";

let mf, db, request, bucket;
const KEY = "campaign-opens-test-key-0123456789abcdef";
const CAMPAIGNER = "session-opens-campaigner";
const MEMBER = "session-opens-member";
const T0 = Date.UTC(2026, 11, 5, 9, 0);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 2, 88, 0, 0, 0, 200, 1, 2, 3]);

before(async () => {
  const t = Date.now();
  ({ mf, db, request } = await startWorker(
    [
      `INSERT INTO domains (id, name, active, created_at) VALUES ('d1', 'alpha.test', 1, ${t});`,
      `INSERT INTO mailboxes (id, address, display_name, active, created_at) VALUES ('mb1', 'hello@alpha.test', 'Hello', 1, ${t});`,
      `INSERT INTO users (id, email, name, password_hash, role, can_campaign, created_at) VALUES ('uc', 'camp@alpha.test', 'Cam', 'x', 'member', 1, ${t});`,
      `INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('um', 'member@alpha.test', 'Mel', 'x', 'member', ${t});`,
      `INSERT INTO mailbox_members (mailbox_id, user_id) VALUES ('mb1', 'uc');`,
      `INSERT INTO mailbox_members (mailbox_id, user_id) VALUES ('mb1', 'um');`,
      ...[
        [CAMPAIGNER, "uc"],
        [MEMBER, "um"],
      ].map(([s, u]) => `INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (${q(sha256(s))}, '${u}', ${t + 3600e3}, ${t});`),
      `INSERT INTO senders (id, email, name, domain, status, created_at, updated_at) VALUES ('s1', 'news@news.alpha.test', 'Alpha news', 'news.alpha.test', 'verified', ${t}, ${t});`,
      `INSERT INTO settings (key, value) VALUES ('campaign_postal_address', '1 Main Street');`,
      `INSERT INTO lists (id, name, description, confirm, created_at, updated_at) VALUES ('news', 'Newsletter', '', 0, ${t}, ${t});`,
      `INSERT INTO lists (id, name, description, confirm, created_at, updated_at) VALUES ('quiet', 'Quiet list', '', 0, ${t}, ${t});`,
      ...["sa", "sb", "sc"].map(
        (id) => `INSERT INTO subscribers (id, email, first_name, last_name, language, fields, created_at, updated_at) VALUES ('${id}', '${id}@example.com', 'Name ${id}', '', NULL, '{}', ${t}, ${t});`,
      ),
      ...["sa", "sb", "sc"].map((id) => `INSERT INTO list_members (list_id, subscriber_id, status, source, joined_at, created_at, updated_at) VALUES ('news', '${id}', 'subscribed', 'manual', ${t}, ${t}, ${t});`),
    ].join("\n"),
    { bindings: { SETTINGS_KEY: KEY } },
  ));
  bucket = await mf.getR2Bucket("MAIL_BUCKET");
});
after(() => mf?.dispose());

/* Tokens signed as src/lib/list-links.ts signs them, with the same key. */
const enc = new TextEncoder();
const b64url = (bytes) => Buffer.from(bytes).toString("base64url");
async function hmac() {
  const base = await webcrypto.subtle.importKey("raw", enc.encode(KEY), "HKDF", false, ["deriveKey"]);
  return webcrypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: enc.encode("gentlemail list links") }, base, { name: "HMAC", hash: "SHA-256", length: 256 }, false, ["sign"]);
}
async function sign(parts) {
  const body = b64url(enc.encode(parts.join(".")));
  return `${body}.${b64url(new Uint8Array(await webcrypto.subtle.sign("HMAC", await hmac(), enc.encode(body))))}`;
}
const openToken = (c) => sign(["open", c.campaignId, c.subscriberId, ...(c.image ? [c.image] : [])]);

/** A draft to the newsletter, written directly; `image` puts an uploaded header image in R2. */
async function draft({ track = false, image = true } = {}) {
  const id = crypto.randomUUID();
  const file = image ? crypto.randomUUID() : "";
  if (image) await bucket.put(`campaigns/${id}/header/${file}`, PNG, { httpMetadata: { contentType: "image/png" } });
  const number = Math.floor(Math.random() * 1e9);
  await db.batch([
    db
      .prepare(
        `INSERT INTO campaigns (id, number, name, sender_id, reply_mailbox_id, default_language, header_image, track_opens, created_at, updated_at)
         VALUES (?, ?, 'Opens', 's1', 'mb1', 'en', ?, ?, ?, ?)`,
      )
      .bind(id, number, file, track ? 1 : 0, T0, T0),
    db.prepare("INSERT INTO campaign_versions (campaign_id, language, subject, preview, html, text, button_label, button_url, updated_at) VALUES (?, 'en', 'Hi', '', '<p>Hi</p>', 'Hi', '', '', ?)").bind(id, T0),
    db.prepare("INSERT INTO campaign_lists (campaign_id, list_id) VALUES (?, 'news')").bind(id),
  ]);
  return { id, file };
}

/** Sends a campaign to everyone with a fake Send; returns what was sent. */
async function send(id) {
  await startCampaign(db, id, { at: T0, now: T0 });
  const sent = [];
  const deps = {
    db,
    now: () => T0,
    sleep: async () => {},
    send: async (mail) => (sent.push(mail), { ok: true, providerId: `provider-${sent.length}` }),
    base: BASE,
    openUrl: async (c) => `${BASE}/o/${await openToken(c)}`,
    unsubscribeUrl: async (c) => `${BASE}/u/${c.subscriberId}`,
    footer: () => ({ reason: "You subscribed.", sender: "Alpha", address: "1 Main Street", unsubscribeLabel: "Unsubscribe", unsubscribeUrl: "#" }),
    limits: async () => ({ maxPerSecond: 14, remaining24h: 1000 }),
  };
  for (let next = T0; next !== null; ) next = (await runBatch(deps, id)).next;
  return sent;
}

const rowOf = (id, subscriber) => db.prepare("SELECT opened_at, open_count FROM campaign_sends WHERE campaign_id = ? AND subscriber_id = ?").bind(id, subscriber).first();
const opens = async () => (await db.prepare("SELECT COALESCE(SUM(open_count), 0) AS n FROM campaign_sends").first()).n;
const until = async (check, ms = 5000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
};
/** Recording happens after the answer: wait a moment for anything it would write. */
const settle = () => new Promise((r) => setTimeout(r, 300));
const openPath = (html) => html.match(/src="http:\/\/gentlemail\.test(\/o\/[^"]+)"/)?.[1];

describe("opens off (the default)", () => {
  test("every email loads the shared image address, nothing is recorded, and the page says nothing about opens", async () => {
    const { id, file } = await draft();
    assert.equal((await db.prepare("SELECT track_opens FROM campaigns WHERE id = ?").bind(id).first()).track_opens, 0);
    const sent = await send(id);
    assert.equal(sent.length, 3);
    for (const m of sent) {
      assert.ok(m.html.includes(`<img src="${BASE}/campaign-image/${id}/${file}"`));
      assert.doesNotMatch(m.html, /\/o\//);
      assert.doesNotMatch(m.html, /width="1" height="1"/);
    }
    assert.equal((await request(`/campaign-image/${id}/${file}`)).status, 200);
    await settle();
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM campaign_sends WHERE campaign_id = ? AND (opened_at IS NOT NULL OR open_count > 0)").bind(id).first("n"), 0);
    const page = await (await request(`/campaigns/${id}`, { headers: { Cookie: `kb_session=${CAMPAIGNER}` } })).text();
    assert.doesNotMatch(page, /Opens are approximate/);
  });
});

describe("opens on", () => {
  test("each email has its own address; the first load records opened_at, later ones only count", async () => {
    const { id } = await draft({ track: true });
    const sent = await send(id);
    const paths = sent.map((m) => openPath(m.html));
    assert.ok(paths.every(Boolean), "each email loads its image from /o/");
    assert.equal(new Set(paths).size, 3, "one address per person");
    for (const m of sent) assert.doesNotMatch(m.html, /campaign-image/, "not the shared address");

    const anna = sent.find((m) => m.to === "sa@example.com");
    const path = openPath(anna.html);
    const res = await request(path);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "image/png");
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), PNG, "the image itself, for Gmail's proxy");
    assert.equal(res.headers.get("set-cookie"), null);
    assert.match(res.headers.get("cache-control"), /no-store/);
    assert.ok(await until(async () => (await rowOf(id, "sa")).opened_at !== null), "recorded");
    const first = (await rowOf(id, "sa")).opened_at;
    await request(path);
    assert.ok(await until(async () => (await rowOf(id, "sa")).open_count === 2));
    assert.equal((await rowOf(id, "sa")).opened_at, first, "the first open stays");
    assert.equal((await rowOf(id, "sb")).opened_at, null, "nobody else's");

    // The campaign page: opened, and the rate of those sent, with why it's approximate.
    const page = await (await request(`/campaigns/${id}`, { headers: { Cookie: `kb_session=${CAMPAIGNER}` } })).text();
    assert.match(page, /Opened/);
    assert.match(page, /33% of sent/);
    assert.match(page, /Opens are approximate/);
  });

  test("a campaign without a header image gets an invisible 1×1 image, which records the same way", async () => {
    const { id } = await draft({ track: true, image: false });
    const sent = await send(id);
    for (const m of sent) assert.match(m.html, /<img src="http:\/\/gentlemail\.test\/o\/[^"]+" alt="" width="1" height="1"/);
    const res = await request(openPath(sent[0].html));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "image/gif");
    const gif = Buffer.from(await res.arrayBuffer());
    assert.equal(gif.subarray(0, 6).toString(), "GIF89a");
    assert.equal(gif.readUInt16LE(6) * gif.readUInt16LE(8), 1, "1×1");
    assert.ok(await until(async () => (await db.prepare("SELECT COUNT(*) AS n FROM campaign_sends WHERE campaign_id = ? AND opened_at IS NOT NULL").bind(id).first("n")) === 1));
  });

  test("a made-up, changed or other kind of token gets the invisible image only, records nothing and says nothing", async () => {
    const { id } = await draft({ track: true });
    const sent = await send(id);
    const path = openPath(sent[0].html);
    const [body, sig] = path.slice(3).split(".");
    const before = await opens();
    const tries = [
      // Its signature changed: never the campaign's image (it could be a draft's), nothing recorded.
      [`/o/${body}.${sig.slice(0, -2)}${sig.endsWith("AA") ? "BB" : "AA"}`, "image/gif"],
      // Someone else's row claimed with this signature.
      [`/o/${b64url(enc.encode(`open.${id}.sb`))}.${sig}`, "image/gif"],
      // An unsubscribe link's token: signed, but not for this.
      [`/o/${await sign(["unsubscribe", "sa", "news", id])}`, "image/gif"],
      // Made up.
      ["/o/nothing-here", "image/gif"],
      ["/o/a.b.c", "image/gif"],
      [`/o/${b64url(enc.encode(`open.${crypto.randomUUID()}.sa`))}.xx`, "image/gif"],
    ];
    for (const [p, type] of tries) {
      const res = await request(p);
      assert.equal(res.status, 200, p);
      assert.equal(res.headers.get("content-type"), type, p);
      assert.equal(res.headers.get("set-cookie"), null);
      const text = Buffer.from(await res.arrayBuffer()).toString("latin1");
      for (const secret of [id, "sa@example.com", "sb@example.com", "Opens", "Newsletter"]) assert.ok(!text.includes(secret), `${p} says nothing about ${secret}`);
    }
    await settle();
    assert.equal(await opens(), before, "nothing recorded");
  });

  test("a forged token naming a draft gets the invisible image, not the draft's header, whether or not the campaign exists", async () => {
    const { id } = await draft({ track: true });
    for (const campaign of [id, crypto.randomUUID()]) {
      const res = await request(`/o/${b64url(enc.encode(`open.${campaign}.x`))}.junk`);
      assert.equal(res.headers.get("content-type"), "image/gif", campaign);
    }
  });

  test("emails keep their header image after a finished campaign is deleted", async () => {
    const { id } = await draft({ track: true });
    const sent = await send(id);
    assert.equal((await db.prepare("SELECT status FROM campaigns WHERE id = ?").bind(id).first()).status, "done");
    assert.equal((await call("deleteCampaignAction", [id])).ok, true);
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM campaigns WHERE id = ?").bind(id).first("n"), 0);
    const res = await request(openPath(sent[0].html));
    assert.equal(res.headers.get("content-type"), "image/png");
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), PNG);
  });

  test("the Opened rate counts the same people on both sides: those sent it, and those not sure it went", async () => {
    const { id } = await draft({ track: true });
    const sent = await send(id);
    // Interrupted: two of the three are "not sure it went"; all three load the image.
    await db.prepare("UPDATE campaign_sends SET status = 'unknown' WHERE campaign_id = ? AND subscriber_id != 'sa'").bind(id).run();
    for (const m of sent) await request(openPath(m.html));
    assert.ok(await until(async () => (await db.prepare("SELECT COUNT(*) AS n FROM campaign_sends WHERE campaign_id = ? AND opened_at IS NOT NULL").bind(id).first("n")) === 3));
    const page = await (await request(`/campaigns/${id}`, { headers: { Cookie: `kb_session=${CAMPAIGNER}` } })).text();
    assert.match(page, /100% of sent/);
    assert.doesNotMatch(page, /300% of sent/);
  });

  test("a valid token of a campaign that doesn't record opens records nothing", async () => {
    const { id } = await draft();
    await send(id);
    const res = await request(`/o/${await openToken({ campaignId: id, subscriberId: "sa" })}`);
    assert.equal(res.status, 200);
    await settle();
    assert.equal((await rowOf(id, "sa")).open_count, 0);
  });

  test("the email itself: a pixel only when there's no header image", () => {
    const c = { subject: "s", preview: "", html: "<p>x</p>", text: "x", buttonLabel: "", buttonUrl: "" };
    assert.match(renderCampaign({ ...c, pixel: "https://mail.example.com/o/t" }, { email: "a@example.com" }).html, /width="1" height="1"/);
    const both = renderCampaign({ ...c, headerImage: "https://mail.example.com/o/t", pixel: "https://mail.example.com/o/t" }, { email: "a@example.com" }).html;
    assert.doesNotMatch(both, /width="1" height="1"/);
    assert.equal(both.match(/\/o\/t/g).length, 1, "loaded once");
  });
});

/* ---------- The switch, from the editor ---------- */

async function call(name, args, session = CAMPAIGNER) {
  const multipart = new Response(await encodeReply(args));
  const res = await request(`/campaigns?__rsc&__rsc_action_id=${encodeURIComponent(`/src/app/actions/campaigns.ts#${name}`)}`, {
    method: "POST",
    headers: { ...(session && { Cookie: `kb_session=${session}` }), Origin: BASE, "Content-Type": multipart.headers.get("content-type"), "x-rsc-data-only": "true" },
    body: await multipart.arrayBuffer(),
  });
  if (res.status !== 200) return { status: res.status };
  const payload = await createFromReadableStream(res.body, { serverConsumerManifest: { moduleMap: {}, serverModuleMap: {}, moduleLoading: null } });
  return payload.actionResult;
}
const editorForm = (id, over = {}) => {
  const f = new FormData();
  const fields = { id, name: "Opens", languages: "en", default_language: "en", sender_id: "s1", reply_mailbox_id: "mb1", batch_size: "", interval_minutes: "", list_ids: "news", subject_en: "Hi", preview_en: "", html_en: "<p>Hi</p>", button_label_en: "", button_url_en: "", ...over };
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) f.append(k, v);
  return f;
};
const tracks = async (id) => (await db.prepare("SELECT track_opens FROM campaigns WHERE id = ?").bind(id).first()).track_opens;

describe("the Track opens switch", () => {
  test("only people with the Campaigns right turn it on, only while the campaign is a draft; Duplicate keeps it", async () => {
    const { id } = await draft();
    assert.equal((await call("saveCampaignAction", [editorForm(id, { track_opens: "on" })], MEMBER)).status, 403);
    assert.ok([303, 401].includes((await call("saveCampaignAction", [editorForm(id, { track_opens: "on" })], null)).status));
    assert.equal(await tracks(id), 0);
    assert.equal((await call("saveCampaignAction", [editorForm(id, { track_opens: "on" })])).ok, true);
    assert.equal(await tracks(id), 1);
    // Saved without it: off again.
    assert.equal((await call("saveCampaignAction", [editorForm(id)])).ok, true);
    assert.equal(await tracks(id), 0);
    await call("saveCampaignAction", [editorForm(id, { track_opens: "on" })]);
    const copy = (await call("duplicateCampaignAction", [id])).redirect.split("/").pop();
    assert.equal(await tracks(copy), 1);
    // Once started, it stays as it was.
    await db.prepare("UPDATE campaigns SET status = 'sending' WHERE id = ?").bind(id).run();
    assert.equal((await call("saveCampaignAction", [editorForm(id)])).ok, false);
    assert.equal(await tracks(id), 1);
  });

  test("the editor shows it off for a new campaign", async () => {
    const { id } = await draft();
    const html = await (await request(`/campaigns/${id}`, { headers: { Cookie: `kb_session=${CAMPAIGNER}` } })).text();
    assert.match(html, /Track opens/);
    assert.match(html, /role="switch"[^>]*aria-checked="false"/);
  });

  test("a list says it may record opens once one of its campaigns does (for the subscribe page)", async () => {
    assert.equal(await listTracksOpens(db, "quiet"), false);
    assert.equal(await listTracksOpens(db, "news"), true);
  });
});
