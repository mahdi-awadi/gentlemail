"use server";

import { env, waitUntil } from "cloudflare:workers";
import { requestInfo, serverAction } from "rwsdk/worker";
import { type ActionResult, fail, ok, signedIn, text } from "@/app/actions/guards";
import { COMPOSER_HTML_LIMIT, COMPOSER_RAW_LIMIT, cleanComposerHtml, composerText } from "@/lib/compose-html";
import { type MessageRow, deleteMessageForever, getMailboxForUser, isFolder } from "@/lib/db";
import { SendError, sendMail } from "@/lib/outbound";
import { deleteStored, draftFiles, draftFilesForSending, getDraft } from "@/lib/drafts";
import { readSignature } from "@/lib/signature";
import { signatureProblemText } from "@/app/actions/signature-errors";
import { learnFrom } from "@/lib/spam";
import { byteLength, chunks, isEmail, parseAddressList } from "@/lib/util";
import type { MessageDescriptor } from "@lingui/core";
import { msg, t } from "@lingui/core/macro";
import { i18n } from "@/lib/i18n";

/* Mailbox mutations. signedIn runs first; each action then checks access to the mailbox. */

const mailboxFor = (id: string) => getMailboxForUser(requestInfo.ctx.user!, id);

export type MailAction = "read" | "unread" | "star" | "unstar" | "archive" | "trash" | "spam" | "inbox" | "delete";

/** The send errors the webmail words itself; others (from the email service) are shown as they come. */
const sendErrorText = (e: SendError) => {
  if (e.message === "The message and its attachments exceed the 25 MB limit.")
    return t({ id: "errors.message_limit", message: "The message and its attachments exceed the 25 MB limit." });
  if (e.message === "Maximum 50 recipients per email.") return t({ id: "errors.max_recipients", message: "Maximum 50 recipients per email." });
  if (e.message === "A message can carry at most 32 files, images inside it included.")
    return t({ id: "errors.max_files", message: "A message can carry at most 32 files, images inside it included." });
  if (e.message === "Add at least one recipient.") return t({ id: "errors.no_recipient", message: "Add at least one recipient." });
  const off = e.message.match(/^Sending from (.+) is disabled\.$/);
  if (off) return t({ id: "errors.sending_disabled", message: `Sending from ${off[1]} is disabled.` });
  const blocked = e.code === "recipient_blocked" && e.message.slice(e.message.indexOf(": ") + 2);
  if (blocked) return t({ id: "errors.recipient_blocked", message: `Not sent: mail to ${blocked} bounced before, or they don't want any. An admin can take an address off the do-not-send list.` });
  return e.message;
};

const DONE: Partial<Record<MailAction, MessageDescriptor>> = {
  archive: msg({ id: "done.archive", message: "Archived." }),
  trash: msg({ id: "done.trash", message: "Moved to trash." }),
  spam: msg({ id: "done.spam", message: "Marked as spam. Future mail from this sender goes to spam." }),
  inbox: msg({ id: "done.inbox", message: "Moved to inbox." }),
  delete: msg({ id: "done.delete", message: "Deleted forever." }),
};

export const updateMessages = serverAction([
  signedIn,
  async (input: {
    mailboxId: string;
    /** Thread ids (scope "thread") or message ids (scope "message"). */
    ids: string[];
    scope: "thread" | "message";
    /** For threads: only touch the messages in this folder. */
    folder?: string;
    action: MailAction;
  }): Promise<ActionResult> => {
    const mailbox = await mailboxFor(input.mailboxId);
    if (!mailbox) return fail(t({ id: "errors.no_mailbox_access", message: "You don't have access to this mailbox." }));
    const ids = input.ids.filter(Boolean).slice(0, 500);
    if (!ids.length) return fail(t({ id: "errors.select_one", message: "Select at least one conversation." }));

    const col = input.scope === "message" ? "id" : "thread_id";
    const inFolder = input.scope === "thread" && input.folder && isFolder(input.folder);
    const msgs: MessageRow[] = [];
    for (const part of chunks(ids)) {
      const { results } = await env.DB.prepare(
        `SELECT * FROM messages WHERE mailbox_id = ? AND ${col} IN (${part.map(() => "?").join(",")}) ${inFolder ? "AND folder = ?" : ""}`,
      )
        .bind(mailbox.id, ...part, ...(inFolder ? [input.folder] : []))
        .all<MessageRow>();
      msgs.push(...results);
    }
    if (!msgs.length) return ok();
    const update = (set: string, ...vals: unknown[]) =>
      env.DB.batch(
        chunks(msgs.map((m) => m.id)).map((part) =>
          env.DB.prepare(`UPDATE messages SET ${set} WHERE id IN (${part.map(() => "?").join(",")})`).bind(...vals, ...part),
        ),
      );

    switch (input.action) {
      case "read":
        await update("is_read = 1");
        break;
      case "unread":
        await update("is_read = 0");
        break;
      case "star":
        await update("is_starred = 1");
        break;
      case "unstar":
        await update("is_starred = 0");
        break;
      case "archive":
      case "trash":
        await update("folder = ?", input.action);
        break;
      case "spam":
        await update("folder = 'spam', is_read = 1, spam_reason = ?", "You marked it as spam, so this sender is blocked.");
        await learnFrom(msgs, "block");
        break;
      case "inbox":
        // Out of spam means "not spam": trust the sender from now on.
        if (msgs.some((m) => m.folder === "spam")) await learnFrom(msgs.filter((m) => m.folder === "spam"), "allow");
        await update("folder = CASE direction WHEN 'out' THEN 'sent' ELSE 'inbox' END, spam_reason = NULL");
        break;
      case "delete":
        for (const m of msgs) if (m.folder === "trash" || m.folder === "spam") await deleteMessageForever(m);
        break;
      default:
        return fail(t({ id: "errors.unknown_action", message: "Unknown action." }));
    }
    if (input.action === "inbox" && msgs.some((m) => m.folder === "spam")) return ok(t({ id: "done.not_spam", message: "Not spam. Mail from this sender stays in the inbox." }));
    const done = DONE[input.action];
    return ok(done && i18n._(done));
  },
]);

/**
 * Marks a conversation read once its page has opened. Kept out of the page
 * render, which only reads. Matches the messages the page shows (trash only
 * when opened from Trash), with no list of ids, so any thread size works.
 */
export const markThreadRead = serverAction([
  signedIn,
  async (input: { mailboxId: string; threadId: string; folder: string }): Promise<ActionResult> => {
    const mailbox = await mailboxFor(input.mailboxId);
    if (!mailbox) return fail(t({ id: "errors.no_mailbox_access", message: "You don't have access to this mailbox." }));
    await env.DB.prepare(
      `UPDATE messages SET is_read = 1 WHERE mailbox_id = ? AND thread_id = ? AND is_read = 0
       ${input.folder === "trash" ? "" : "AND folder != 'trash'"}`,
    )
      .bind(mailbox.id, input.threadId)
      .run();
    return ok();
  },
]);

export const sendMessage = serverAction([
  signedIn,
  async (form: FormData): Promise<ActionResult> => {
    const mailbox = await mailboxFor(text(form, "mailbox_id"));
    if (!mailbox) return fail(t({ id: "errors.no_mailbox_access", message: "You don't have access to this mailbox." }));
    if (!mailbox.active) return fail(t({ id: "errors.mailbox_off", message: "This mailbox is turned off, so it can't send." }));

    const to = parseAddressList(text(form, "to"));
    const cc = parseAddressList(text(form, "cc"));
    const bcc = parseAddressList(text(form, "bcc"));
    if (!to.length && !cc.length && !bcc.length) return fail(t({ id: "errors.no_recipient", message: "Add at least one recipient." }));
    const bad = [...to, ...cc, ...bcc].find((a) => !isEmail(a.address));
    if (bad) return fail(t({ id: "errors.bad_address", message: `${bad.address} isn't a valid address.` }));

    // Written in a draft: its files were uploaded as they were added, and it goes once the message is sent.
    const draftId = text(form, "draft_id");
    const draft = draftId ? await getDraft(requestInfo.ctx.user!, mailbox.id, draftId) : null;
    const stored = draft ? await draftFiles(draft.id) : [];
    const files = [];
    if (draft) {
      const kept = await draftFilesForSending(draft.id);
      if (!kept) return fail(t({ id: "drafts.file_missing", message: "A file in this draft can't be read. Remove it and add it again." }));
      files.push(...kept);
    }
    let total = files.reduce((n, f) => n + f.content.byteLength, 0);
    for (const f of form.getAll("files")) {
      if (typeof f === "string" || !f.size) continue;
      total += f.size;
      files.push({ filename: f.name, type: f.type, content: await f.arrayBuffer() });
    }
    if (total > 25 * 1024 * 1024) return fail(t({ id: "errors.attachments_limit", message: "Attachments are limited to 25 MB in total." }));

    // The composer posts HTML: keep only its own formatting, and write the text version from that.
    // A form without it (older page still open) sends its plain-text body as before.
    const rawHtml = form.get("html");
    let body = String(form.get("body") ?? "");
    let html: string | undefined;
    if (typeof rawHtml === "string" && rawHtml.trim()) {
      if (rawHtml.length > COMPOSER_RAW_LIMIT) return fail(t({ id: "errors.too_long", message: "This message is too long to send." }));
      const clean = await cleanComposerHtml(rawHtml);
      const plain = composerText(clean);
      // The limit that counts: what is sent and kept, in bytes.
      if (byteLength(clean) + byteLength(plain) > COMPOSER_HTML_LIMIT) return fail(t({ id: "errors.too_long", message: "This message is too long to send." }));
      if (plain) {
        html = clean;
        body = plain;
      }
    }

    const originalId = text(form, "original");
    const original = originalId
      ? await env.DB.prepare("SELECT * FROM messages WHERE id = ? AND mailbox_id = ?").bind(originalId, mailbox.id).first<MessageRow>()
      : null;
    const modeRaw = text(form, "mode");
    const mode = modeRaw === "reply" || modeRaw === "forward" ? modeRaw : null;

    // Sent by mistake, most likely. A forward says something without a word added.
    if (!body.trim() && !files.length && !(original && mode === "forward")) {
      return fail(t({ id: "errors.empty_message", message: "Write a message or attach a file first." }));
    }

    try {
      await sendMail({
        mailbox,
        to,
        cc,
        bcc,
        subject: text(form, "subject"),
        body,
        html,
        includeSignature: form.get("signature") === "on",
        files,
        original,
        mode,
        alsoRun: draft ? [env.DB.prepare("DELETE FROM drafts WHERE id = ?").bind(draft.id)] : [],
      });
    } catch (e) {
      return fail(e instanceof SendError ? sendErrorText(e) : t({ id: "errors.send_failed", message: "Sending failed. Try again in a moment." }));
    }
    if (stored.length) waitUntil(deleteStored(stored.map((f) => f.r2_key)));
    if (original && mode === "reply") {
      return ok(t({ id: "done.reply_sent", message: "Reply sent." }), { redirect: `/mb/${mailbox.id}/thread/${original.thread_id}?f=${original.folder}` });
    }
    return ok(t({ id: "done.sent", message: "Message sent." }), { redirect: `/mb/${mailbox.id}/sent` });
  },
]);

export const saveMailboxSettings = serverAction([
  signedIn,
  async (form: FormData): Promise<ActionResult> => {
    const mailbox = await mailboxFor(text(form, "mailbox_id"));
    if (!mailbox) return fail(t({ id: "errors.no_mailbox_access", message: "You don't have access to this mailbox." }));
    const signature = await readSignature(form, mailbox);
    if (signature.problem) return fail(signatureProblemText(signature.problem));
    const { statement, done } = await signature.save();
    await env.DB.batch([
      statement,
      env.DB.prepare("UPDATE mailboxes SET display_name = ? WHERE id = ?").bind(text(form, "display_name") || mailbox.display_name, mailbox.id),
    ]);
    await done();
    return ok(t({ id: "done.settings_saved", message: "Settings saved." }));
  },
]);

export const removeSenderRule = serverAction([
  signedIn,
  async (mailboxId: string, ruleId: string): Promise<ActionResult> => {
    const mailbox = await mailboxFor(mailboxId);
    if (!mailbox) return fail(t({ id: "errors.no_mailbox_access", message: "You don't have access to this mailbox." }));
    await env.DB.prepare("DELETE FROM sender_rules WHERE id = ? AND mailbox_id = ?").bind(ruleId, mailbox.id).run();
    return ok(t({ id: "done.sender_removed", message: "Sender removed from the list." }));
  },
]);
