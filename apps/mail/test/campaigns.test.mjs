/*
 * Writing campaigns (PRD 16, phase 3): variables, who a campaign reaches, the pace admins allow, Reply-To mailboxes,
 * templates and duplicates, and who may do any of it. The pure parts (variables, pace, recipients) are run directly;
 * the rest calls the server functions as the webmail does, and reads the database.
 */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createFromReadableStream, encodeReply } from "react-server-dom-webpack/client.edge";
import { BASE, q, sha256, startWorker } from "./harness.mjs";
import { fill, headerImageUrl, renderCampaign, variablesIn, versionFor } from "../src/lib/campaign-render.ts";
import { checkCampaignPace, checkPaceSettings, clampPace, effectivePace, readPaceSettings } from "../src/lib/campaign-pace.ts";
import { countRecipients } from "../src/lib/campaign-recipients.ts";

let mf, db, request;
const ADMIN = "session-campaigns-admin";
const CAMPAIGNER = "session-campaigns-campaigner"; // the Campaigns right, member of mb1 only
const MEMBER = "session-campaigns-member"; // no Campaigns right
const API_KEY = `gm_test_campaigns_${"k".repeat(24)}`;

before(async () => {
  const t = Date.now();
  const sub = (id, email, first, fields = "{}", language = null) =>
    `INSERT INTO subscribers (id, email, first_name, last_name, language, fields, created_at, updated_at) VALUES ('${id}', '${email}', '${first}', '', ${q(language)}, ${q(fields)}, ${t}, ${t});`;
  const member = (list, id, status) => `INSERT INTO list_members (list_id, subscriber_id, status, source, created_at, updated_at) VALUES ('${list}', '${id}', '${status}', 'manual', ${t}, ${t});`;
  ({ mf, db, request } = await startWorker(
    [
      `INSERT INTO domains (id, name, active, created_at) VALUES ('d1', 'alpha.test', 1, ${t});`,
      `INSERT INTO mailboxes (id, address, display_name, active, created_at) VALUES ('mb1', 'hello@alpha.test', 'Hello', 1, ${t});`,
      `INSERT INTO mailboxes (id, address, display_name, active, created_at) VALUES ('mb2', 'secret-box@alpha.test', 'Secret', 1, ${t});`,
      `INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('ua', 'admin@alpha.test', 'Ada', 'x', 'admin', ${t});`,
      `INSERT INTO users (id, email, name, password_hash, role, can_campaign, created_at) VALUES ('uc', 'camp@alpha.test', 'Cam', 'x', 'member', 1, ${t});`,
      `INSERT INTO users (id, email, name, password_hash, role, created_at) VALUES ('um', 'member@alpha.test', 'Mel', 'x', 'member', ${t});`,
      `INSERT INTO mailbox_members (mailbox_id, user_id) VALUES ('mb1', 'uc');`,
      `INSERT INTO mailbox_members (mailbox_id, user_id) VALUES ('mb1', 'um');`,
      ...[
        [ADMIN, "ua"],
        [CAMPAIGNER, "uc"],
        [MEMBER, "um"],
      ].map(([s, u]) => `INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (${q(sha256(s))}, '${u}', ${t + 3600e3}, ${t});`),
      `INSERT INTO api_keys (id, name, prefix, key_hash, scopes, created_at) VALUES ('k1', 'k1', 'gm_test', ${q(sha256(API_KEY))}, '', ${t});`,
      `INSERT INTO api_key_list_grants (key_id, list_id, can_read, can_write) VALUES ('k1', '', 1, 1);`,
      `INSERT INTO senders (id, email, name, domain, status, created_at, updated_at) VALUES ('s1', 'news@news.alpha.test', 'Alpha news', 'news.alpha.test', 'verified', ${t}, ${t});`,
      `INSERT INTO senders (id, email, name, domain, status, created_at, updated_at) VALUES ('s2', 'promo@promo.alpha.test', 'Promo', 'promo.alpha.test', 'pending', ${t}, ${t});`,
      `INSERT INTO lists (id, name, description, confirm, created_at, updated_at) VALUES ('l1', 'Product updates', '', 1, ${t}, ${t});`,
      `INSERT INTO lists (id, name, description, confirm, created_at, updated_at) VALUES ('l2', 'Events', '', 0, ${t}, ${t});`,
      `INSERT INTO lists (id, name, description, confirm, created_at, updated_at) VALUES ('l3', 'Elsewhere', '', 0, ${t}, ${t});`,
      `INSERT INTO list_fields (list_id, key, label, type, position) VALUES ('l1', 'company', 'Company', 'text', 0);`,
      // On both chosen lists: counted once.
      sub("p1", "anna@example.com", "Anna", '{"company":"Acme <b>"}', "fr"),
      member("l1", "p1", "subscribed"),
      member("l2", "p1", "subscribed"),
      // On one list each.
      sub("p2", "bob@example.com", "Bob"),
      member("l1", "p2", "subscribed"),
      sub("p3", "chloe@example.com", ""),
      member("l2", "p3", "subscribed"),
      // Left l1 but still on l2: counted (l2).
      sub("p4", "dan@example.com", "Dan"),
      member("l1", "p4", "unsubscribed"),
      member("l2", "p4", "subscribed"),
      // Not counted: pending, unsubscribed, bounced, on the do-not-send list, or only on another list.
      sub("p5", "pending@example.com", "Pat"),
      member("l1", "p5", "pending"),
      sub("p6", "gone@example.com", "Gus"),
      member("l1", "p6", "unsubscribed"),
      sub("p7", "bounce@example.com", "Bea"),
      member("l1", "p7", "subscribed"),
      member("l3", "p7", "bounced"),
      sub("p8", "blocked@example.com", "Blo"),
      member("l1", "p8", "subscribed"),
      `INSERT INTO do_not_send (email, reason, detail, created_at) VALUES ('blocked@example.com', 'complaint', '', ${t});`,
      sub("p9", "other@example.com", "Oli"),
      member("l3", "p9", "subscribed"),
    ].join("\n"),
  ));
});
after(() => mf?.dispose());

async function call(name, args, session = CAMPAIGNER, path = "/campaigns", headers = {}, file = "campaigns") {
  const multipart = new Response(await encodeReply(args));
  const res = await request(`${path}?__rsc&__rsc_action_id=${encodeURIComponent(`/src/app/actions/${file}.ts#${name}`)}`, {
    method: "POST",
    headers: {
      ...(session && { Cookie: `kb_session=${session}` }),
      Origin: BASE,
      "Content-Type": multipart.headers.get("content-type"),
      "x-rsc-data-only": "true",
      ...headers,
    },
    body: await multipart.arrayBuffer(),
  });
  if (res.status !== 200) return { status: res.status };
  const payload = await createFromReadableStream(res.body, { serverConsumerManifest: { moduleMap: {}, serverModuleMap: {}, moduleLoading: null } });
  return payload.actionResult;
}

async function query(name, args, session = CAMPAIGNER) {
  const id = encodeURIComponent(`/src/app/actions/campaigns.ts#${name}`);
  const res = await request(`/campaigns?__rsc&__rsc_action_id=${id}&args=${encodeURIComponent(JSON.stringify(args))}`, {
    headers: { ...(session && { Cookie: `kb_session=${session}` }), "x-rsc-data-only": "true" },
  });
  if (res.status !== 200) return { status: res.status };
  const payload = await createFromReadableStream(res.body, { serverConsumerManifest: { moduleMap: {}, serverModuleMap: {}, moduleLoading: null } });
  return payload.actionResult;
}

const form = (fields) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) f.append(k, x);
  return f;
};
const count = async (sql, ...binds) => (await db.prepare(sql).bind(...binds).first()).n;
const page = (path, session) => request(path, { headers: session ? { Cookie: `kb_session=${session}` } : {} });

/** A draft's whole form, as the editor posts it. */
/** The preview's input: every version as the editor has it (one, English, unless given). */
const previewInput = (campaignId, { subscriberId = null, language = "en", defaultLanguage = "en", versions, ...en } = {}) => ({
  campaignId,
  language,
  defaultLanguage,
  subscriberId,
  listName: en.listName ?? "",
  senderName: en.senderName ?? "",
  versions: versions ?? { en: { subject: en.subject ?? "", preview: en.preview ?? "", html: en.html ?? "", buttonLabel: en.buttonLabel ?? "", buttonUrl: en.buttonUrl ?? "" } },
});

const editorForm = (id, over = {}) =>
  form({
    id,
    name: "December newsletter",
    languages: ["en"],
    default_language: "en",
    sender_id: "s1",
    reply_mailbox_id: "mb1",
    batch_size: "",
    interval_minutes: "",
    list_ids: ["l1", "l2"],
    subject_en: "Hello {{first_name}}",
    preview_en: "News",
    html_en: '<p>Hi {{first_name | "there"}}</p>',
    button_label_en: "",
    button_url_en: "",
    ...over,
  });

/* Images made of their first bytes, enough to tell what they are. */
const png = (extra = 0) => {
  const b = new Uint8Array(33 + extra);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 2, 88, 0, 0, 0, 200]);
  return new File([b], "header.png", { type: "image/png" });
};
const webp = () => new File([new TextEncoder().encode("RIFF\x10\x00\x00\x00WEBPVP8 rest-of-it")], "header.webp", { type: "image/webp" });
const imageForm = (id, file) => form({ id, image: file });
const headerOf = async (id) => (await db.prepare("SELECT header_image FROM campaigns WHERE id = ?").bind(id).first()).header_image;

async function newCampaign(name = "Test campaign", template = "blank", session = CAMPAIGNER) {
  const r = await call("createCampaignAction", [form({ name, template })], session);
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.redirect.split("/").pop().split("?")[0]; // the first one has ?first=1
}

describe("variables", () => {
  const anna = { email: "anna@example.com", first_name: "Anna", last_name: "", fields: { company: "Acme" } };
  const nobody = { email: "x@example.com", first_name: "", last_name: "", fields: {} };

  test("are filled for each person, with the default when they have nothing", () => {
    assert.equal(fill('Hi {{first_name | "there"}}!', anna, false), "Hi Anna!");
    assert.equal(fill('Hi {{first_name | "there"}}!', nobody, false), "Hi there!");
    assert.equal(fill("Hi {{ first_name }} from {{company}}", anna, false), "Hi Anna from Acme");
    assert.equal(fill("{{email}}", anna, false), "anna@example.com");
    assert.equal(fill("Hi {{ first_name | 'friend' }}", nobody, false), "Hi friend");
    assert.equal(fill("Hi {{first_name | “toi”}}", nobody, false), "Hi toi");
  });

  test("nobody ever sees {{…}}: unknown, broken and stray ones are dropped", () => {
    for (const tpl of ["{{unknown}}", "{{first name}}", "{{ }}", "{{first_name | there}}", "a {{ b", "c }} d", "{{{{first_name}}}}", "{{constructor}}", "{{__proto__}}", "{{toString}}"]) {
      for (const html of [false, true]) {
        const out = fill(tpl, nobody, html);
        assert.ok(!out.includes("{{") && !out.includes("}}"), `${tpl} → ${out}`);
        assert.ok(!/function|object/i.test(out), `${tpl} read an object's own property: ${out}`);
      }
    }
  });

  test("tags inside the braces stay, so formatting stays balanced; text that isn't a variable stays too", () => {
    const anna = { email: "anna@example.com", first_name: "Anna" };
    assert.equal(fill("<p><strong>{{first_name</strong>}}, hi</p>", anna, true), "<p><strong>Anna</strong>, hi</p>");
    assert.equal(fill("<p>Use {{</p><p>to start}}</p>", anna, true), "<p>Use </p><p>to start</p>");
  });

  test("in a link, values are encoded so they stay part of it", () => {
    const odd = { email: "a+b@example.com", first_name: "Anna & co/?x" };
    assert.equal(fill("https://example.com/r/{{email}}?n={{first_name}}", odd, "url"), "https://example.com/r/a%2Bb%40example.com?n=Anna%20%26%20co%2F%3Fx");
  });

  test("in HTML, values and defaults are escaped, and the editor's own markup inside a variable is read through", () => {
    const evil = { email: "e@example.com", first_name: '<script>alert(1)</script>"', fields: { company: "A&B <i>" } };
    assert.equal(fill("<p>Hi {{first_name}}</p>", evil, true), "<p>Hi &lt;script&gt;alert(1)&lt;/script&gt;&quot;</p>");
    assert.equal(fill("{{company}}", evil, true), "A&amp;B &lt;i&gt;");
    // A default typed with brackets arrives escaped from the editor, and goes out escaped.
    assert.equal(fill('{{first_name | "&lt;b&gt;you&lt;/b&gt;"}}', nobody, true), "&lt;b&gt;you&lt;/b&gt;");
    // As the composer writes it: quotes as entities, spaces as &nbsp;, a stray tag inside.
    assert.equal(fill("<p>Hi {{first_name&nbsp;| &quot;there&quot;}}</p>", nobody, true), "<p>Hi there</p>");
    assert.equal(fill("<p>Hi {{<strong>first_name</strong>}}</p>", anna, true), "<p>Hi Anna</p>");
    // In plain text (the subject, the text version) nothing is escaped.
    assert.equal(fill("{{company}}", evil, false), "A&B <i>");
  });

  test("the whole email: subject on one line, HTML and text filled, footer and button", () => {
    const r = renderCampaign(
      { subject: "News for {{first_name | \"you\"}}\n", preview: "Hi", html: '<p style="margin:0">Hello {{first_name}}</p>', text: "Hello {{first_name}}", buttonLabel: "Read", buttonUrl: "https://example.com/?e={{email}}", headerImage: "javascript:alert(1)" },
      anna,
      { reason: "You're receiving this because you subscribed to Product updates.", sender: "Alpha news", address: "1 Main St\nParis", unsubscribeLabel: "Unsubscribe", unsubscribeUrl: "https://mail.example.com/u/abc" },
    );
    assert.equal(r.subject, "News for Anna");
    assert.match(r.html, /Hello Anna/);
    assert.match(r.html, /href="https:\/\/example.com\/\?e=anna%40example.com"/);
    assert.match(r.html, /1 Main St<br>Paris/);
    assert.match(r.html, /href="https:\/\/mail.example.com\/u\/abc"/);
    assert.ok(!r.html.includes("javascript:"), "only https images");
    assert.match(r.text, /^Hello Anna/);
    assert.match(r.text, /Unsubscribe: https:\/\/mail.example.com\/u\/abc/);
    assert.ok(!/\{\{|\}\}/.test(r.subject + r.html + r.text));
  });

  test("the variables a template uses; each person's version", () => {
    assert.deepEqual(variablesIn('Hi {{first_name | "x"}} {{company}} {{first_name}} {{nope nope}}'), ["first_name", "company"]);
    assert.equal(versionFor(["en", "fr"], "fr", "en"), "fr");
    assert.equal(versionFor(["en"], "fr", "en"), "en");
    assert.equal(versionFor(["en", "fr"], null, "fr"), "fr");
  });
});

describe("pace", () => {
  const limits = { maxBatch: 40, minInterval: 5 };
  test("a campaign can go slower than the limits, never faster", () => {
    assert.deepEqual(checkCampaignPace("10", "30", limits), { ok: true, pace: { batchSize: 10, intervalMinutes: 30 } });
    assert.deepEqual(checkCampaignPace("", "", limits), { ok: true, pace: null });
    assert.equal(checkCampaignPace("41", "30", limits).ok, false);
    assert.equal(checkCampaignPace("10", "4", limits).ok, false);
    assert.equal(checkCampaignPace("0", "5", limits).ok, false);
    // One field empty: the default for that one.
    assert.deepEqual(checkCampaignPace("10", "", limits), { ok: true, pace: { batchSize: 10 } });
    assert.deepEqual(checkCampaignPace("", "30", limits), { ok: true, pace: { intervalMinutes: 30 } });
    assert.equal(checkCampaignPace("", "4", limits).ok, false);
    assert.deepEqual(clampPace({ batchSize: 500, intervalMinutes: 0 }, limits), { batchSize: 40, intervalMinutes: 5 });
  });
  test("admins' settings stay within 100 a batch and 1 minute apart, and the default within them", () => {
    assert.equal(checkPaceSettings({ batchSize: 50, intervalMinutes: 15, maxBatch: 101, minInterval: 1 }).ok, false);
    assert.equal(checkPaceSettings({ batchSize: 50, intervalMinutes: 15, maxBatch: 100, minInterval: 0 }).ok, false);
    assert.equal(checkPaceSettings({ batchSize: 60, intervalMinutes: 15, maxBatch: 50, minInterval: 1 }).ok, false);
    assert.equal(checkPaceSettings({ batchSize: 50, intervalMinutes: 2, maxBatch: 50, minInterval: 5 }).ok, false);
    assert.deepEqual(readPaceSettings(null), { pace: { batchSize: 50, intervalMinutes: 15 }, limits: { maxBatch: 100, minInterval: 1 } });
    assert.deepEqual(readPaceSettings('{"limits":{"maxBatch":5000,"minInterval":0},"pace":{"batchSize":900,"intervalMinutes":0}}').limits, { maxBatch: 100, minInterval: 1 });
    assert.deepEqual(effectivePace({ batchSize: 80 }, readPaceSettings('{"limits":{"maxBatch":20,"minInterval":3}}')), { batchSize: 20, intervalMinutes: 15 });
  });
});

describe("recipients", () => {
  test("subscribed on any chosen list, each once, minus do-not-send, bounced, unsubscribed and pending", async () => {
    // p1 (both lists), p2, p3, p4 (left l1, on l2).
    assert.equal(await countRecipients(db, ["l1", "l2"]), 4);
    assert.equal(await countRecipients(db, ["l1"]), 2);
    assert.equal(await countRecipients(db, ["l2"]), 3);
    assert.equal(await countRecipients(db, []), 0);
    // Many lists are one bound value, whatever their number.
    assert.equal(await countRecipients(db, ["l1", "l2", ...Array.from({ length: 300 }, (_, i) => `nope${i}`)]), 4);
  });

  test("counted for the editor, only for people with the right", async () => {
    assert.equal((await query("countRecipientsQuery", [["l1", "l2"]])).recipients, 4);
    assert.equal((await query("countRecipientsQuery", [["l1", "l2"]], MEMBER)).status, 403);
  });
});

describe("who may write campaigns", () => {
  test("a member without the Campaigns right, an API key and a signed-out visitor get nothing, and nothing changes", async () => {
    const id = await newCampaign("Guarded");
    const before = await count("SELECT COUNT(*) AS n FROM campaigns");
    const name = async () => (await db.prepare("SELECT name FROM campaigns WHERE id = ?").bind(id).first()).name;
    const attempts = [
      ["createCampaignAction", [form({ name: "Sneaky", template: "blank" })]],
      ["saveCampaignAction", [editorForm(id, { name: "Changed" })]],
      ["duplicateCampaignAction", [id]],
      ["deleteCampaignAction", [id]],
      ["uploadHeaderImageAction", [imageForm(id, png())]],
      ["removeHeaderImageAction", [id]],
      ["saveCampaignSettingsAction", [form({ postal_address: "x", batch_size: "1", interval_minutes: "1", max_batch: "1", min_interval: "1", language: "en" })]],
    ];
    for (const [fn, args] of attempts) {
      assert.equal((await call(fn, args, MEMBER)).status, 403, `member: ${fn}`);
      assert.ok([303, 401].includes((await call(fn, args, null)).status), `signed out: ${fn}`);
      assert.ok([303, 401].includes((await call(fn, args, null, "/campaigns", { Authorization: `Bearer ${API_KEY}` })).status), `API key: ${fn}`);
    }
    assert.equal(await count("SELECT COUNT(*) AS n FROM campaigns"), before);
    assert.equal(await name(), "Guarded");
    assert.equal(await count("SELECT COUNT(*) AS n FROM settings WHERE key LIKE 'campaign_%'"), 0);
    // There is no campaign API: a key gets nothing there either.
    assert.equal((await request("/api/v1/campaigns", { headers: { Authorization: `Bearer ${API_KEY}` } })).status, 404);
    assert.equal((await call("previewCampaignQuery", [previewInput(id, { subscriberId: "p1", html: "{{email}}" })], MEMBER)).status, 403);
  });

  test("the pages are restricted the same way", async () => {
    const id = await newCampaign("Paged");
    assert.equal((await page("/campaigns", MEMBER)).status, 403);
    assert.equal((await page(`/campaigns/${id}`, MEMBER)).status, 403);
    assert.equal((await page("/campaigns", null)).status, 303);
    assert.equal((await page("/campaigns", CAMPAIGNER)).status, 200);
    assert.equal((await page(`/campaigns/${id}`, ADMIN)).status, 200);
    assert.equal((await page("/campaigns/nope", CAMPAIGNER)).status, 404);
    // Settings stay admins'.
    assert.equal((await page("/campaigns/settings", CAMPAIGNER)).status, 403);
    assert.equal((await page("/campaigns/settings", ADMIN)).status, 200);
    assert.equal((await page("/campaigns/settings/sending", CAMPAIGNER)).status, 403);
    assert.match(await (await page("/campaigns/settings/sending", ADMIN)).text(), /Postal address/);
  });

  test("the sidebar shows Campaigns to people with the right, not to others", async () => {
    assert.match(await (await page("/campaigns", CAMPAIGNER)).text(), /href="\/campaigns"/);
    assert.doesNotMatch(await (await page("/mb/mb1/inbox", MEMBER)).text(), /href="\/campaigns"/);
  });
});

describe("writing", () => {
  test("New campaign starts a draft in the instance's language, blank or from a ready template", async () => {
    const blank = await newCampaign("Blank one");
    const row = await db.prepare("SELECT * FROM campaigns WHERE id = ?").bind(blank).first();
    assert.equal(row.status, "draft");
    assert.equal(row.default_language, "en");
    assert.equal(row.reply_mailbox_id, null, "no Reply-To by default");
    const fromTpl = await newCampaign("Invite", "invitation");
    const v = await db.prepare("SELECT * FROM campaign_versions WHERE campaign_id = ?").bind(fromTpl).first();
    assert.equal(v.subject, "You're invited");
    assert.match(v.html, /first_name/);
    assert.match(v.text, /We're getting together/);
    assert.equal((await call("createCampaignAction", [form({ name: "  ", template: "blank" })])).ok, false);
    // Numbers for the tagged Reply-To, in order.
    const number = async (id) => (await db.prepare("SELECT number FROM campaigns WHERE id = ?").bind(id).first()).number;
    assert.equal((await number(fromTpl)) - (await number(blank)), 1);
  });

  test("saving keeps the lists, the versions in each language, the sender and the Reply-To", async () => {
    const id = await newCampaign("Two languages");
    const r = await call("saveCampaignAction", [
      editorForm(id, {
        languages: ["en", "fr"],
        default_language: "en",
        subject_fr: "Bonjour {{first_name}}",
        preview_fr: "",
        html_fr: "<p>Salut <b>toi</b><script>x()</script></p>",
        button_label_fr: "Lire",
        button_url_fr: "https://example.com/fr",
      }),
    ]);
    assert.equal(r.ok, true, JSON.stringify(r));
    const c = await db.prepare("SELECT * FROM campaigns WHERE id = ?").bind(id).first();
    assert.equal(c.sender_id, "s1");
    assert.equal(c.reply_mailbox_id, "mb1");
    assert.deepEqual((await db.prepare("SELECT list_id FROM campaign_lists WHERE campaign_id = ? ORDER BY list_id").bind(id).all()).results.map((x) => x.list_id), ["l1", "l2"]);
    const fr = await db.prepare("SELECT * FROM campaign_versions WHERE campaign_id = ? AND language = 'fr'").bind(id).first();
    assert.equal(fr.html, '<p style="margin:0">Salut <strong>toi</strong></p>', "cleaned like the composer");
    assert.equal(fr.text, "Salut toi");
    assert.equal(fr.button_url, "https://example.com/fr");
    // Headings 1 to 3 are kept, styled for mail clients; a deeper one becomes a heading 3. Each is a line of its own.
    const h = await call("saveCampaignAction", [
      editorForm(id, { languages: ["en", "fr"], default_language: "en", subject_fr: "Titres", html_fr: '<h1 class="x" onclick="y()">Grand</h1><h2>Moyen</h2><p>Texte</p><h5>Petit</h5>' }),
    ]);
    assert.equal(h.ok, true, JSON.stringify(h));
    const hv = await db.prepare("SELECT html, text FROM campaign_versions WHERE campaign_id = ? AND language = 'fr'").bind(id).first();
    assert.match(hv.html, /^<h1 style="margin:0 0 8px;font-size:28px;[^"]*">Grand<\/h1><h2 style="[^"]*font-size:22px[^"]*">Moyen<\/h2>/);
    assert.match(hv.html, /<h3 style="[^"]*font-size:18px[^"]*">Petit<\/h3>$/);
    assert.doesNotMatch(hv.html, /onclick|class=|<h5/);
    assert.equal(hv.text, "Grand\nMoyen\nTexte\nPetit");
    // A version left out goes.
    assert.equal((await call("saveCampaignAction", [editorForm(id)])).ok, true);
    assert.equal(await count("SELECT COUNT(*) AS n FROM campaign_versions WHERE campaign_id = ?", id), 1);
    // The default language must have a version.
    assert.equal((await call("saveCampaignAction", [editorForm(id, { default_language: "fr" })])).ok, false);
    // Only verified senders, https images and links.
    assert.equal((await call("saveCampaignAction", [editorForm(id, { sender_id: "s2" })])).ok, false);
    assert.equal((await call("saveCampaignAction", [editorForm(id, { button_url_en: "javascript:alert(1)" })])).ok, false);
  });

  test("Reply-To only takes a mailbox the person can open", async () => {
    const id = await newCampaign("Replies");
    const r = await call("saveCampaignAction", [editorForm(id, { reply_mailbox_id: "mb2" })]);
    assert.equal(r.ok, false);
    assert.equal((await db.prepare("SELECT reply_mailbox_id FROM campaigns WHERE id = ?").bind(id).first()).reply_mailbox_id, null);
    // The editor offers only theirs.
    const html = await (await page(`/campaigns/${id}`, CAMPAIGNER)).text();
    assert.match(html, /hello@alpha\.test/);
    assert.doesNotMatch(html, /secret-box@alpha\.test/);
    // An admin can open every mailbox and picks mb2; the campaigner may keep it, not change it to another they can't open.
    assert.equal((await call("saveCampaignAction", [editorForm(id, { reply_mailbox_id: "mb2" })], ADMIN)).ok, true);
    assert.equal((await call("saveCampaignAction", [editorForm(id, { reply_mailbox_id: "mb2", name: "Kept" })])).ok, true);
    assert.equal((await db.prepare("SELECT reply_mailbox_id FROM campaigns WHERE id = ?").bind(id).first()).reply_mailbox_id, "mb2");
  });

  test("a mailbox's own address as sender: only for people who can open that mailbox, to choose, test or send", async () => {
    const t = Date.now();
    const sender = (id, email) => db.prepare("INSERT INTO senders (id, email, name, domain, status, for_mailbox, created_at, updated_at) VALUES (?, ?, '', 'alpha.test', 'verified', 1, ?, ?)").bind(id, email, t, t).run();
    await sender("own", "hello@alpha.test");
    await sender("other", "secret-box@alpha.test");
    try {
      const id = await newCampaign("From a mailbox");
      const chosen = async () => (await db.prepare("SELECT sender_id FROM campaigns WHERE id = ?").bind(id).first()).sender_id;
      assert.doesNotMatch(await (await page(`/campaigns/${id}`, CAMPAIGNER)).text(), /secret-box@alpha\.test/);
      assert.equal((await call("saveCampaignAction", [editorForm(id, { sender_id: "other" })])).ok, false);
      assert.notEqual(await chosen(), "other");
      assert.equal((await call("saveCampaignAction", [editorForm(id, { sender_id: "own" })])).ok, true);
      assert.equal(await chosen(), "own");
      // An admin picks it: the campaigner still can't send from it.
      assert.equal((await call("saveCampaignAction", [editorForm(id, { sender_id: "other" })], ADMIN)).ok, true);
      for (const [name, args] of [["testSendAction", [id, "me@example.com"]], ["startCampaignAction", [id, null]]]) {
        const r = await call(name, args, CAMPAIGNER, "/campaigns", {}, "campaign-sending");
        assert.match(r.error ?? "", /mailbox you can't open/, name);
      }
      const status = async () => (await db.prepare("SELECT status FROM campaigns WHERE id = ?").bind(id).first()).status;
      assert.equal(await status(), "draft");
      // An admin started it and paused it: the campaigner can't set it going again.
      await db.prepare("UPDATE campaigns SET status = 'paused' WHERE id = ?").bind(id).run();
      const resumed = await call("resumeCampaignAction", [id], CAMPAIGNER, "/campaigns", {}, "campaign-sending");
      assert.match(resumed.error ?? "", /mailbox you can't open/);
      assert.equal(await status(), "paused");
      await db.prepare("UPDATE campaigns SET status = 'draft' WHERE id = ?").bind(id).run();
    } finally {
      await db.prepare("UPDATE campaigns SET sender_id = NULL WHERE sender_id IN ('own', 'other')").run();
      await db.prepare("DELETE FROM senders WHERE id IN ('own', 'other')").run();
    }
  });

  test("without a Reply-To mailbox (or a postal address) a campaign isn't ready to send", async () => {
    const id = await newCampaign("Not ready");
    await call("saveCampaignAction", [editorForm(id, { reply_mailbox_id: "none" })]);
    const html = await (await page(`/campaigns/${id}`, CAMPAIGNER)).text();
    assert.match(html, /Choose the mailbox replies go to/);
    assert.match(html, /postal address/);
    assert.match(html, /4 people/);
    // With both, it is.
    await call("saveCampaignAction", [editorForm(id)]);
    await call("saveCampaignSettingsAction", [form({ postal_address: "1 Main St, Paris", batch_size: "50", interval_minutes: "15", max_batch: "100", min_interval: "1", language: "en" })], ADMIN);
    assert.match(await (await page(`/campaigns/${id}`, CAMPAIGNER)).text(), /CAMPAIGN_DELIVERY/);
  });

  test("a campaign's pace can't be faster than the admins' limits", async () => {
    const id = await newCampaign("Fast");
    const settings = (over) => call("saveCampaignSettingsAction", [form({ postal_address: "1 Main St", batch_size: "20", interval_minutes: "15", max_batch: "40", min_interval: "5", language: "en", ...over })], ADMIN);
    assert.equal((await settings({})).ok, true);
    assert.equal((await settings({ max_batch: "500" })).ok, false);
    assert.equal((await settings({ min_interval: "0" })).ok, false);
    assert.equal((await call("saveCampaignAction", [editorForm(id, { batch_size: "41", interval_minutes: "10" })])).ok, false);
    assert.equal((await call("saveCampaignAction", [editorForm(id, { batch_size: "10", interval_minutes: "4" })])).ok, false);
    assert.equal((await call("saveCampaignAction", [editorForm(id, { batch_size: "40", interval_minutes: "5" })])).ok, true);
    const c = await db.prepare("SELECT batch_size, interval_minutes FROM campaigns WHERE id = ?").bind(id).first();
    assert.deepEqual({ ...c }, { batch_size: 40, interval_minutes: 5 });
    await settings({ batch_size: "50", interval_minutes: "15", max_batch: "100", min_interval: "1" });
  });

  test("Duplicate makes a new draft with the same content, lists and settings; Delete removes a draft", async () => {
    const id = await newCampaign("Original");
    await call("saveCampaignAction", [editorForm(id, { name: "Original" })]);
    const r = await call("duplicateCampaignAction", [id]);
    assert.equal(r.ok, true);
    const copy = r.redirect.split("/").pop();
    assert.notEqual(copy, id);
    const c = await db.prepare("SELECT * FROM campaigns WHERE id = ?").bind(copy).first();
    assert.equal(c.name, "Original (copy)");
    assert.equal(c.status, "draft");
    assert.equal(c.reply_mailbox_id, "mb1");
    assert.equal(await count("SELECT COUNT(*) AS n FROM campaign_lists WHERE campaign_id = ?", copy), 2);
    assert.equal((await db.prepare("SELECT subject FROM campaign_versions WHERE campaign_id = ?").bind(copy).first()).subject, "Hello {{first_name}}");
    assert.equal((await call("deleteCampaignAction", [copy])).ok, true);
    assert.equal(await count("SELECT COUNT(*) AS n FROM campaigns WHERE id = ?", copy), 0);
    assert.equal(await count("SELECT COUNT(*) AS n FROM campaign_versions WHERE campaign_id = ?", copy), 0);
  });

  test("a campaign that started can't be changed", async () => {
    const id = await newCampaign("Started");
    await db.prepare("UPDATE campaigns SET status = 'sending' WHERE id = ?").bind(id).run();
    assert.equal((await call("saveCampaignAction", [editorForm(id, { name: "Changed" })])).ok, false);
    assert.equal((await call("deleteCampaignAction", [id])).ok, false);
    assert.equal((await db.prepare("SELECT name FROM campaigns WHERE id = ?").bind(id).first()).name, "Started");
  });

  test("paragraphs are spaced as in the editor: a new line is a new line, only an empty line makes a gap", async () => {
    const id = await newCampaign("Spacing");
    const r = await call("previewCampaignQuery", [previewInput(id, { html: "<p>One</p><p>Two</p><p><br></p><p>Three</p>" })]);
    assert.match(r.html, /<p style="margin:0">One<\/p><p style="margin:0">Two<\/p><p style="margin:0"><br><\/p><p style="margin:0">Three<\/p>/);
    assert.doesNotMatch(r.html, /margin:0 0 12px/);
  });

  test("the preview shows one subscriber's details, escaped, and the footer in their language", async () => {
    const id = await newCampaign("Preview");
    await call("saveCampaignAction", [editorForm(id)]);
    const r = await call("previewCampaignQuery", [
      previewInput(id, { subscriberId: "p1", listName: "Product updates", senderName: "Alpha news", subject: "Hi {{first_name}}", html: "<p>From {{company}}</p>" }),
    ]);
    assert.equal(r.subject, "Hi Anna");
    assert.match(r.html, /From Acme &lt;b&gt;/);
    assert.match(r.html, /Vous recevez/, "Anna's language is French");
    // Someone on no list of this campaign is never read.
    const other = await call("previewCampaignQuery", [previewInput(id, { subscriberId: "p9", subject: 'Hi {{first_name | "there"}}' })]);
    assert.equal(other.subject, "Hi there");
  });

  test("the preview as someone shows the version they'd get, with its footer, and says which", async () => {
    const id = await newCampaign("Two languages");
    await call("saveCampaignAction", [editorForm(id)]);
    const versions = {
      en: { subject: "Hello {{first_name}}", preview: "", html: "<p>English</p>", buttonLabel: "", buttonUrl: "" },
      fr: { subject: "Bonjour {{first_name}}", preview: "", html: "<p>Français</p>", buttonLabel: "", buttonUrl: "" },
    };
    // The English tab is open; Anna reads French.
    const anna = await call("previewCampaignQuery", [previewInput(id, { subscriberId: "p1", language: "en", versions })]);
    assert.equal(anna.language, "fr");
    assert.equal(anna.subject, "Bonjour Anna");
    assert.match(anna.html, /Français/);
    assert.doesNotMatch(anna.html, /English/);
    assert.match(anna.html, /Vous recevez/);
    // The sample person: the open tab.
    const sample = await call("previewCampaignQuery", [previewInput(id, { language: "en", versions })]);
    assert.equal(sample.language, "en");
    assert.match(sample.html, /English/);
  });
});

describe("fixes from review", () => {
  const row = (id) => db.prepare("SELECT sender_id, reply_mailbox_id, batch_size, interval_minutes FROM campaigns WHERE id = ?").bind(id).first();
  const versionOf = (id) => db.prepare("SELECT button_url FROM campaign_versions WHERE campaign_id = ? AND language = 'en'").bind(id).first();

  test("a variable in the button's link is kept as typed; one in the address's host or scheme is refused", async () => {
    const id = await newCampaign("Link");
    assert.equal((await call("saveCampaignAction", [editorForm(id, { button_label_en: "Go", button_url_en: "https://example.com/r/{{email}}?n={{ first_name }}" })])).ok, true);
    assert.equal((await versionOf(id)).button_url, "https://example.com/r/{{email}}?n={{ first_name }}");
    for (const bad of ["https://{{email}}/x", "{{first_name}}", "javascript:{{email}}", "https://ex ample.com/{{email}}"])
      assert.equal((await call("saveCampaignAction", [editorForm(id, { button_label_en: "Go", button_url_en: bad })])).ok, false, bad);
    // Each person gets their own link.
    const r = await call("previewCampaignQuery", [previewInput(id, { subscriberId: "p1", buttonLabel: "Go", buttonUrl: "https://example.com/r/{{email}}" })]);
    assert.ok(r.html.includes(`https://example.com/r/${encodeURIComponent("anna@example.com")}`), r.html);
  });

  test("only one pace field filled: saved, the other stays the default", async () => {
    const id = await newCampaign("Pace");
    const r = await call("saveCampaignAction", [editorForm(id, { batch_size: "", interval_minutes: "30" })]);
    assert.equal(r.ok, true, JSON.stringify(r));
    const c = await row(id);
    assert.deepEqual([c.batch_size, c.interval_minutes], [null, 30]);
  });

  test("a draft whose sender is no longer verified still saves; None clears the sender and the Reply-To", async () => {
    const id = await newCampaign("Unverified");
    assert.equal((await call("saveCampaignAction", [editorForm(id)])).ok, true);
    await db.prepare("UPDATE senders SET status = 'failed' WHERE id = 's1'").run();
    try {
      assert.equal((await call("saveCampaignAction", [editorForm(id, { name: "Still saves" })])).ok, true);
      assert.equal((await row(id)).sender_id, "s1");
      // Its page offers it, marked, and None.
      const html = await (await page(`/campaigns/${id}`, CAMPAIGNER)).text();
      // In the editor's props (the menu draws its options once opened).
      assert.match(html, /news@news\.alpha\.test \(not verified\)/);
      assert.equal((await call("saveCampaignAction", [editorForm(id, { sender_id: "none", reply_mailbox_id: "none" })])).ok, true);
      assert.deepEqual([(await row(id)).sender_id, (await row(id)).reply_mailbox_id], [null, null]);
      // A sender that isn't verified can't be newly chosen.
      assert.equal((await call("saveCampaignAction", [editorForm(id, { sender_id: "s2" })])).ok, false);
    } finally {
      await db.prepare("UPDATE senders SET status = 'verified' WHERE id = 's1'").run();
    }
  });
});

describe("send button", () => {
  test("a draft that can't go yet says why from Send…, instead of a button that does nothing", async () => {
    const id = await newCampaign("Not ready");
    const html = await (await page(`/campaigns/${id}`, CAMPAIGNER)).text();
    assert.match(html, /data-testid="send-blocked"/);
    assert.match(html, /aria-disabled="true"/);
    // The reasons travel with it, so the popover can list them.
    assert.match(html, /Choose at least one list\./);
    assert.doesNotMatch(html, /<button[^>]*disabled=""[^>]*>[^<]*<svg[^>]*lucide-send/);
  });
});

describe("header image", () => {
  test("a PNG, JPEG, GIF or WebP up to 2 MB is kept and served to anyone, with a long cache and nothing else", async () => {
    const id = await newCampaign("Pictured");
    const r = await call("uploadHeaderImageAction", [imageForm(id, png())]);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.match(r.data.image, /^[0-9a-f-]{36}$/);
    assert.equal(await headerOf(id), r.data.image);
    // Signed out, as a mail app or its proxy fetches it.
    const res = await request(`/campaign-image/${id}/${r.data.image}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "image/png");
    assert.match(res.headers.get("cache-control"), /public, max-age=31536000/);
    assert.equal(res.headers.get("set-cookie"), null);
    assert.equal((await res.arrayBuffer()).byteLength, 33);
    // The editor's preview loads it from the app.
    const preview = await call("previewCampaignQuery", [previewInput(id, { subject: "Hi", html: "<p>x</p>" })]);
    assert.ok(preview.html.includes(`src="${BASE}/campaign-image/${id}/${r.data.image}"`), preview.html);
    // Replacing it (a WebP) deletes the one before.
    const again = await call("uploadHeaderImageAction", [imageForm(id, webp())]);
    assert.equal(again.ok, true, JSON.stringify(again));
    assert.equal((await request(`/campaign-image/${id}/${r.data.image}`)).status, 404);
    assert.equal((await request(`/campaign-image/${id}/${again.data.image}`)).headers.get("content-type"), "image/webp");
  });

  test("anything else is refused, by its bytes and its size, and nothing changes", async () => {
    const id = await newCampaign("Refused");
    const kept = (await call("uploadHeaderImageAction", [imageForm(id, png())])).data.image;
    const fake = new File([new TextEncoder().encode("<svg onload=alert(1)>")], "header.png", { type: "image/png" });
    assert.equal((await call("uploadHeaderImageAction", [imageForm(id, fake)])).ok, false, "named .png, but not one");
    assert.equal((await call("uploadHeaderImageAction", [imageForm(id, png(2 * 1024 * 1024))])).ok, false, "over 2 MB");
    assert.equal((await call("uploadHeaderImageAction", [form({ id })])).ok, false, "no file");
    assert.equal(await headerOf(id), kept);
    assert.equal((await request(`/campaign-image/${id}/${kept}`)).status, 200);
  });

  test("only people with the Campaigns right change it, only on a draft; everyone with the right shares it", async () => {
    const id = await newCampaign("Guarded image");
    const kept = (await call("uploadHeaderImageAction", [imageForm(id, png())])).data.image;
    for (const [session, statuses] of [[MEMBER, [403]], [null, [303, 401]]]) {
      assert.ok(statuses.includes((await call("uploadHeaderImageAction", [imageForm(id, webp())], session)).status));
      assert.ok(statuses.includes((await call("removeHeaderImageAction", [id], session)).status));
    }
    assert.ok([303, 401].includes((await call("removeHeaderImageAction", [id], null, "/campaigns", { Authorization: `Bearer ${API_KEY}` })).status));
    assert.equal(await headerOf(id), kept);
    assert.equal((await request(`/campaign-image/${id}/${kept}`)).status, 200);
    // Campaigns belong to everyone with the right: an admin may replace another person's image.
    assert.equal((await call("uploadHeaderImageAction", [imageForm(id, png())], ADMIN)).ok, true);
    // Once it has started, nobody does.
    const now = await headerOf(id);
    await db.prepare("UPDATE campaigns SET status = 'sending' WHERE id = ?").bind(id).run();
    assert.equal((await call("uploadHeaderImageAction", [imageForm(id, webp())])).ok, false);
    assert.equal((await call("removeHeaderImageAction", [id])).ok, false);
    assert.equal(await headerOf(id), now);
    assert.equal((await request(`/campaign-image/${id}/${now}`)).status, 200);
  });

  test("Remove deletes it; Duplicate gets its own copy; deleting a draft deletes its image", async () => {
    const id = await newCampaign("Copied");
    await call("saveCampaignAction", [editorForm(id)]);
    const image = (await call("uploadHeaderImageAction", [imageForm(id, png())])).data.image;
    const copy = (await call("duplicateCampaignAction", [id])).redirect.split("/").pop();
    const copied = await headerOf(copy);
    assert.match(copied, /^[0-9a-f-]{36}$/);
    assert.notEqual(copied, image);
    assert.equal((await request(`/campaign-image/${copy}/${copied}`)).status, 200);
    // Saving the editor leaves the image alone.
    assert.equal((await call("saveCampaignAction", [editorForm(copy)])).ok, true);
    assert.equal(await headerOf(copy), copied);
    // Removing the copy's leaves the original's.
    assert.equal((await call("removeHeaderImageAction", [copy])).ok, true);
    assert.equal(await headerOf(copy), "");
    assert.equal((await request(`/campaign-image/${copy}/${copied}`)).status, 404);
    assert.equal((await request(`/campaign-image/${id}/${image}`)).status, 200);
    assert.equal((await call("deleteCampaignAction", [id])).ok, true);
    assert.equal((await request(`/campaign-image/${id}/${image}`)).status, 404);
  });

  test("the public address finds nothing but header images, and says nothing more", async () => {
    const id = await newCampaign("Nothing else");
    for (const path of [
      `/campaign-image/${id}/00000000-0000-4000-8000-000000000000`,
      `/campaign-image/${id}/..%2F..%2Fatt`,
      "/campaign-image/nope/nope",
      `/campaign-image/${id}/`,
    ]) {
      const res = await request(path);
      assert.equal(res.status, 404, path);
      assert.doesNotMatch(await res.text(), /campaign|Nothing else/i);
    }
  });

  test("a campaign saved with an image address before uploads still goes out with it", () => {
    assert.equal(headerImageUrl("https://mail.example.com", "c1", "https://example.com/header.png"), "https://example.com/header.png");
    assert.equal(headerImageUrl("https://mail.example.com", "c1", "f1"), "https://mail.example.com/campaign-image/c1/f1");
    assert.equal(headerImageUrl("https://mail.example.com", "c1", ""), "");
    const r = renderCampaign({ subject: "s", preview: "", html: "<p>x</p>", text: "x", buttonLabel: "", buttonUrl: "", headerImage: "https://example.com/header.png" }, { email: "a@example.com" });
    assert.match(r.html, /<img src="https:\/\/example.com\/header.png"/);
  });
});
