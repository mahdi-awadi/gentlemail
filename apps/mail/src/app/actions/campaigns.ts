"use server";

import { env } from "cloudflare:workers";
import { requestInfo, serverAction, serverQuery } from "rwsdk/worker";
import { type ActionResult, adminOnly, campaignsOnly, fail, ok, text } from "@/app/actions/guards";
import { checkCampaignPace, checkPaceSettings } from "@/lib/campaign-pace";
import { readConditions } from "@/lib/campaign-conditions";
import { type PreviewPerson, countRecipients, personOption, someRecipients } from "@/lib/campaign-recipients";
import { HEADER_IMAGE_LIMIT, deleteHeaderImage, headerImageType, storeHeaderImage } from "@/lib/campaign-image";
import { type Person, type Rendered, headerImageUrl, renderCampaign, versionFor } from "@/lib/campaign-render";
import { campaignFooter } from "@/lib/campaign-footer";
import {
  type VersionInput,
  campaignSettings,
  createCampaign,
  deleteCampaign,
  duplicateCampaign,
  getCampaign,
  isEditable,
  maySendFrom,
  saveCampaign,
  saveCampaignSettings,
  setHeaderImage,
} from "@/lib/campaigns";
import { COMPOSER_RAW_LIMIT, cleanComposerHtml, composerText } from "@/lib/compose-html";
import { senderNotYours } from "@/app/actions/campaign-sending-errors";
import { getMailboxForUser } from "@/lib/db";
import { LOCALES, isLocale } from "@/lib/i18n";
import { cleanName, parseFields } from "@/lib/lists";
import { t } from "@lingui/core/macro";

/*
 * Campaigns: writing them, and their settings. Every function checks the Campaigns right (campaignsOnly), and admin
 * for the instance's settings, whatever page it's posted from.
 */

const user = () => requestInfo.ctx.user!;
const gone = () => fail(t({ id: "campaigns.gone", message: "This campaign no longer exists." }));
const started = () => fail(t({ id: "campaigns.started", message: "This campaign has started: it can't be changed any more. Duplicate it to write a new one." }));

/**
 * An https address, or '' (http too for the button: some event pages are). Checked with its variables ({{email}})
 * standing in for a value, and kept as typed, so they're filled in for each person when it's sent.
 */
const cleanUrl = (s: string, allowHttp = false) => {
  const v = s.trim().slice(0, 2000);
  if (!v) return "";
  const standIn = v.replace(/\{\{[^{}]*\}\}/g, "x");
  if (/\s/.test(standIn)) return null;
  try {
    const u = new URL(standIn);
    if (u.protocol !== "https:" && !(allowHttp && u.protocol === "http:")) return null;
    // A variable may go in the path or the query, never in the scheme or the host.
    if (!/^https?:\/\/[^/?#{}]+(?:[/?#]|$)/i.test(v)) return null;
    return v;
  } catch {
    return null;
  }
};

export const createCampaignAction = serverAction([
  campaignsOnly,
  async (form: FormData): Promise<ActionResult> => {
    const name = cleanName(text(form, "name"));
    if (!name) return fail(t({ id: "campaigns.enter_name", message: "Give the campaign a name, such as December newsletter." }));
    const template = text(form, "template");
    const settings = await campaignSettings();
    const first = !(await env.DB.prepare("SELECT 1 FROM campaigns LIMIT 1").first());
    const id = await createCampaign({ name, userId: user().id, language: settings.language, template: template && template !== "blank" ? template : null });
    // The instance's first campaign: its page congratulates instead of the notice.
    if (first) return ok(undefined, { redirect: `/campaigns/${id}?first=1` });
    return ok(t({ id: "campaigns.created", message: "Campaign created." }), { redirect: `/campaigns/${id}` });
  },
]);

/** Reads one language's version from the editor's form. */
async function readVersion(form: FormData, language: string): Promise<VersionInput | { error: string }> {
  const raw = String(form.get(`html_${language}`) ?? "");
  if (raw.length > COMPOSER_RAW_LIMIT) return { error: t({ id: "campaigns.too_long", message: "This campaign is too long. Make it shorter." }) };
  const html = await cleanComposerHtml(raw, { headings: true });
  const buttonUrl = cleanUrl(text(form, `button_url_${language}`), true);
  if (buttonUrl === null) return { error: t({ id: "campaigns.button_url_invalid", message: "The button's link must be a web address starting with https://." }) };
  return {
    language,
    subject: text(form, `subject_${language}`).replace(/[\r\n]+/g, " ").slice(0, 300),
    preview: text(form, `preview_${language}`).slice(0, 300),
    html,
    text: composerText(html),
    buttonLabel: text(form, `button_label_${language}`).slice(0, 80),
    buttonUrl,
  };
}

/** Saves a draft from the editor. Only drafts change; the Reply-To mailbox must be one the person can open. */
export const saveCampaignAction = serverAction([
  campaignsOnly,
  async (form: FormData): Promise<ActionResult> => {
    const id = text(form, "id");
    const c = await getCampaign(id);
    if (!c) return gone();
    if (!isEditable(c.status)) return started();
    const name = cleanName(text(form, "name"));
    if (!name) return fail(t({ id: "campaigns.enter_name", message: "Give the campaign a name, such as December newsletter." }));

    const languages = [...new Set(form.getAll("languages").map(String))].filter(isLocale);
    if (!languages.length) return fail(t({ id: "campaigns.need_version", message: "Write the campaign in at least one language." }));
    const defaultLanguage = text(form, "default_language");
    if (!languages.includes(defaultLanguage as (typeof LOCALES)[number])) return fail(t({ id: "campaigns.default_missing", message: "The default language needs its own version." }));

    // Replies go to a mailbox this person can open, or the one already chosen (another person may have picked it).
    const reply = text(form, "reply_mailbox_id");
    let replyMailboxId: string | null = null;
    if (reply && reply !== "none") {
      if (reply !== c.reply_mailbox_id && !(await getMailboxForUser(user(), reply)))
        return fail(t({ id: "campaigns.reply_not_yours", message: "Choose a mailbox you can open for replies." }));
      replyMailboxId = reply;
    }
    const sender = text(form, "sender_id");
    let senderId: string | null = null;
    if (sender && sender !== "none") {
      // A new choice must be verified; the one already saved is kept even if it no longer is (sending says so).
      if (sender !== c.sender_id && !(await env.DB.prepare("SELECT 1 FROM senders WHERE id = ? AND status = 'verified'").bind(sender).first()))
        return fail(t({ id: "campaigns.sender_unverified", message: "This sender isn't on an active domain yet." }));
      if (sender !== c.sender_id && !(await maySendFrom(user(), sender))) return fail(senderNotYours());
      senderId = sender;
    }

    const settings = await campaignSettings();
    const pace = checkCampaignPace(text(form, "batch_size"), text(form, "interval_minutes"), settings.pace.limits);
    if (!pace.ok) {
      const { maxBatch, minInterval } = settings.pace.limits;
      return fail(
        pace.problem === "batch"
          ? t({ id: "campaigns.pace_batch", message: `A batch is between 1 and ${maxBatch} people: admins set the limit.` })
          : t({ id: "campaigns.pace_interval", message: `Leave at least ${minInterval} minutes between batches: admins set the limit.` }),
      );
    }

    const listIds = [...new Set(form.getAll("list_ids").map(String))].slice(0, 500);
    let conditions: unknown = [];
    try {
      conditions = JSON.parse(String(form.get("conditions") ?? "[]"));
    } catch {}
    const versions: VersionInput[] = [];
    for (const language of languages) {
      const v = await readVersion(form, language);
      if ("error" in v) return fail(v.error);
      versions.push(v);
    }
    if (!(await saveCampaign(id, { name, senderId, replyMailboxId, defaultLanguage, trackOpens: form.get("track_opens") === "on", pace: pace.pace, listIds, conditions: readConditions(conditions), versions }))) return started();
    return ok(t({ id: "campaigns.saved", message: "Campaign saved." }));
  },
]);

/**
 * A draft's header image, picked in the editor: PNG, JPEG, GIF or WebP (read from its bytes, not its name), up to
 * 2 MB. Stored at once (the rest of the editor is saved with Save); the image it replaces is deleted.
 */
export const uploadHeaderImageAction = serverAction([
  campaignsOnly,
  async (form: FormData): Promise<ActionResult<{ image: string }>> => {
    const id = text(form, "id");
    const c = await getCampaign(id);
    if (!c) return gone();
    if (!isEditable(c.status)) return started();
    const file = form.get("image");
    if (!file || typeof file === "string" || !file.size) return fail(t({ id: "campaigns.image_none", message: "Choose an image first." }));
    if (file.size > HEADER_IMAGE_LIMIT) return fail(t({ id: "campaigns.image_size", message: "The header image can be at most 2 MB." }));
    const bytes = await file.arrayBuffer();
    const type = headerImageType(bytes);
    if (!type) return fail(t({ id: "campaigns.image_type", message: "Use a PNG, JPEG, GIF or WebP image." }));
    const image = await storeHeaderImage(id, bytes, type);
    if (!(await setHeaderImage(id, c.header_image, image))) {
      await deleteHeaderImage(id, image);
      return fail(t({ id: "campaigns.image_changed", message: "This campaign changed meanwhile. Reload the page and try again." }));
    }
    await deleteHeaderImage(id, c.header_image);
    return ok(t({ id: "campaigns.image_added", message: "Header image added." }), { data: { image } });
  },
]);

/** Takes a draft's header image away, and deletes it. */
export const removeHeaderImageAction = serverAction([
  campaignsOnly,
  async (id: string): Promise<ActionResult> => {
    const c = await getCampaign(String(id));
    if (!c) return gone();
    if (!isEditable(c.status)) return started();
    if (!c.header_image) return ok();
    if (!(await setHeaderImage(c.id, c.header_image, ""))) return fail(t({ id: "campaigns.image_changed", message: "This campaign changed meanwhile. Reload the page and try again." }));
    await deleteHeaderImage(c.id, c.header_image);
    return ok(t({ id: "campaigns.image_removed", message: "Header image removed." }));
  },
]);

export const duplicateCampaignAction = serverAction([
  campaignsOnly,
  async (id: string): Promise<ActionResult> => {
    const c = await getCampaign(id);
    if (!c) return gone();
    const copy = await duplicateCampaign(id, user().id, cleanName(t({ id: "campaigns.copy_name", message: `${c.name} (copy)` })));
    if (!copy) return gone();
    return ok(t({ id: "campaigns.duplicated", message: "Duplicated: this is the new draft." }), { redirect: `/campaigns/${copy}` });
  },
]);

export const deleteCampaignAction = serverAction([
  campaignsOnly,
  async (id: string): Promise<ActionResult> => {
    const c = await getCampaign(id);
    if (!c) return gone();
    if (!(await deleteCampaign(id))) return fail(t({ id: "campaigns.delete_sending", message: "Cancel the campaign before deleting it." }));
    // A draft's image goes with it. One that started keeps it: emails already delivered still show it.
    if (c.status === "draft") await deleteHeaderImage(id, c.header_image);
    return ok(t({ id: "campaigns.deleted", message: `${c.name} deleted.` }), { redirect: "/campaigns" });
  },
]);

/**
 * While the lists and conditions are being chosen: how many people the campaign would reach, how many are on the
 * lists before the conditions, and a few who match, to preview as.
 */
export const countRecipientsQuery = serverQuery([
  campaignsOnly,
  async (listIds: string[], rawConditions?: unknown): Promise<{ recipients: number; onLists: number; people: PreviewPerson[] }> => {
    const ids = Array.isArray(listIds) ? listIds.map(String).slice(0, 500) : [];
    const conditions = readConditions(rawConditions);
    const [recipients, onLists, people] = await Promise.all([
      countRecipients(env.DB, ids, conditions),
      conditions.length ? countRecipients(env.DB, ids) : null,
      someRecipients(env.DB, ids, 20, conditions),
    ]);
    return { recipients, onLists: onLists ?? recipients, people: people.map(personOption) };
  },
]);

/** One language version as the editor has it now. */
type PreviewVersion = { subject: string; preview: string; html: string; buttonLabel: string; buttonUrl: string };

/**
 * The campaign as one person will see it, from what's in the editor now (saved or not): the version they would get
 * (the open one, for the sample person), the variables filled with that subscriber's details (or none, to see the
 * defaults), and the footer in the same language. Says which version it shows.
 */
export const previewCampaignQuery = serverQuery(
  [
    campaignsOnly,
    async (input: {
      campaignId: string;
      /** The version open in the editor, and the campaign's default. */
      language: string;
      defaultLanguage: string;
      subscriberId: string | null;
      listName: string;
      senderName: string;
      /** Every version, by language. */
      versions: Record<string, PreviewVersion>;
    }): Promise<(Rendered & { language: string }) | null> => {
      if (!input || !input.versions || typeof input.versions !== "object") return null;
      const languages = Object.keys(input.versions).filter((l) => LOCALES.includes(l as never)).slice(0, LOCALES.length);
      if (!languages.length) return null;
      let person: Person = { email: "anna@example.com", first_name: "", last_name: "", fields: {} };
      let language: string = languages.includes(input.language) ? input.language : languages[0];
      // The footer is in the person's own language, as when it's sent, whichever version they get.
      let footerLanguage: string | null = language;
      if (input.subscriberId) {
        // Only someone on one of this campaign's lists: the preview reads nobody else.
        const s = await env.DB.prepare(
          `SELECT s.email, s.first_name, s.last_name, s.language, s.fields FROM subscribers s
           WHERE s.id = ? AND EXISTS (SELECT 1 FROM list_members lm JOIN campaign_lists cl ON cl.list_id = lm.list_id AND cl.campaign_id = ? WHERE lm.subscriber_id = s.id)`,
        )
          .bind(String(input.subscriberId), String(input.campaignId))
          .first<{ email: string; first_name: string; last_name: string; language: string | null; fields: string }>();
        if (s) {
          person = { email: s.email, first_name: s.first_name, last_name: s.last_name, fields: parseFields(s.fields) };
          // Their version, as sending picks it: their language's, or the default.
          language = versionFor(languages, s.language, languages.includes(input.defaultLanguage) ? input.defaultLanguage : languages[0]);
          footerLanguage = s.language ?? language;
        }
      }
      const v = input.versions[language];
      if (!v || typeof v.html !== "string" || v.html.length > COMPOSER_RAW_LIMIT) return null;
      const html = await cleanComposerHtml(v.html, { headings: true });
      // The image is the one recorded (uploads are saved at once), from this app, as the page loads it.
      const c = await getCampaign(String(input.campaignId));
      const settings = await campaignSettings();
      const str = (v: unknown, max = 2000) => String(v ?? "").slice(0, max);
      const rendered = renderCampaign(
        {
          subject: str(v.subject, 300),
          preview: str(v.preview, 300),
          html,
          text: composerText(html),
          buttonLabel: str(v.buttonLabel, 80),
          buttonUrl: cleanUrl(str(v.buttonUrl), true) ?? "",
          headerImage: c ? headerImageUrl(new URL(requestInfo.request.url).origin, c.id, c.header_image) : "",
        },
        person,
        campaignFooter(footerLanguage, { listName: str(input.listName, 200), senderName: str(input.senderName, 200), postalAddress: settings.postalAddress, unsubscribeUrl: "#" }),
      );
      return { ...rendered, language };
    },
  ],
  { method: "POST" },
);

/* ---------- Campaigns → Settings (admins) ---------- */

export const saveCampaignSettingsAction = serverAction([
  adminOnly,
  async (form: FormData): Promise<ActionResult> => {
    const checked = checkPaceSettings({
      batchSize: text(form, "batch_size"),
      intervalMinutes: text(form, "interval_minutes"),
      maxBatch: text(form, "max_batch"),
      minInterval: text(form, "min_interval"),
    });
    if (!checked.ok) {
      return fail(
        {
          max_batch: t({ id: "campaign_settings.max_batch_invalid", message: "The largest batch is between 1 and 100 people." }),
          min_interval: t({ id: "campaign_settings.min_interval_invalid", message: "The shortest wait between batches is at least 1 minute." }),
          batch: t({ id: "campaign_settings.batch_invalid", message: "The default batch can't be larger than the largest batch." }),
          interval: t({ id: "campaign_settings.interval_invalid", message: "The default wait can't be shorter than the shortest wait." }),
        }[checked.problem],
      );
    }
    const language = text(form, "language");
    await saveCampaignSettings({
      postalAddress: String(form.get("postal_address") ?? "").trim().replace(/\r\n/g, "\n").slice(0, 500),
      pace: checked.settings,
      language: isLocale(language) ? language : "en",
    });
    return ok(t({ id: "campaign_settings.saved", message: "Campaign settings saved." }));
  },
]);
