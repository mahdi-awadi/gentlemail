import { env } from "cloudflare:workers";
import type { RequestInfo } from "rwsdk/worker";
import { Download, ImageOff, Megaphone, OctagonAlert } from "lucide-react";
import { MessageCard } from "@/app/components/message-card";
import { Pane, threadTitle } from "@/app/components/pane";
import { MarkThreadRead, ThreadBar } from "@/app/components/thread-actions";
import { IconButton } from "@/app/components/ui/icon-button";
import { isThreadMuted } from "@/lib/notifications";
import { MailFrame } from "@/app/components/mail-frame";
import { draftItem } from "@/app/pages/drafts";
import { ThreadDraft } from "@/app/pages/drafts-views";
import { threadDrafts } from "@/lib/drafts";
import { ThreadReply } from "@/app/components/thread-reply";
import { missing } from "@/app/pages/errors";
import { redirect } from "@/app/http";
import { spamReasonText as spamReason } from "@/lib/spam";
import {
  type AttachmentRow,
  type MessageRow,
  getMailboxForUser,
  isFolder,
  listAttachments,
  parseAddrs,
} from "@/lib/db";
import { formatAddr, formatBytes, formatDate, htmlHasOwnColors, initials } from "@/lib/util";
import { plural, t } from "@lingui/core/macro";

/* ---------- Conversation view ---------- */

/** The open email, in the pane MailLayout keeps for it. */
export async function ThreadPage(ri: RequestInfo) {
  const { params, ctx, request } = ri;
  const user = ctx.user!;
  const mailbox = await getMailboxForUser(user, params.mailboxId);
  if (!mailbox) return missing(ri, "mailbox");
  const url = new URL(request.url);
  const folder = isFolder(url.searchParams.get("f") ?? "") ? url.searchParams.get("f")! : "inbox";

  const { results: msgs } = await env.DB.prepare(
    `SELECT * FROM messages WHERE mailbox_id = ? AND thread_id = ? ${folder === "trash" ? "" : "AND folder != 'trash'"} ORDER BY date ASC`,
  )
    .bind(mailbox.id, params.threadId)
    .all<MessageRow>();
  if (!msgs.length) {
    // Just moved to Trash or deleted by an action from this email: the next one, or the list, is on its way.
    if (ri.isAction) return <Pane open top={<ThreadBar />}>{null}</Pane>;
    // Opened from a link or reloaded once nothing of it is left in this folder: back to the folder.
    return redirect(`/mb/${mailbox.id}/${folder}`);
  }

  const hasUnread = msgs.some((m) => !m.is_read);
  const atts = await listAttachments(msgs.map((m) => m.id));
  const byMsg = new Map<string, AttachmentRow[]>();
  for (const a of atts) byMsg.set(a.message_id, [...(byMsg.get(a.message_id) ?? []), a]);

  const last = msgs[msgs.length - 1];
  const lastIncoming = [...msgs].reverse().find((m) => m.direction === "in") ?? last;
  const drafts = await threadDrafts(user, mailbox.id, params.threadId);
  const muted = await isThreadMuted(user.id, mailbox.id, params.threadId);
  const people = new Set(msgs.map((m) => m.from_addr.toLowerCase())).size;
  // Replies to campaigns: which campaign, and which subscriber wrote it.
  const replies = msgs.filter((m) => m.campaign_id);
  const labels = new Map<string, { campaign: string; campaignId: string; subscriber: string }>();
  if (replies.length) {
    const { results } = await env.DB.prepare(
      `SELECT m.id, c.id AS campaign_id, c.name, s.email, s.first_name, s.last_name FROM messages m
       JOIN campaigns c ON c.id = m.campaign_id LEFT JOIN subscribers s ON s.id = m.campaign_subscriber_id
       WHERE m.mailbox_id = ? AND m.thread_id = ? AND m.campaign_id IS NOT NULL`,
    )
      .bind(mailbox.id, params.threadId)
      .all<{ id: string; campaign_id: string; name: string; email: string | null; first_name: string | null; last_name: string | null }>();
    for (const r of results)
      labels.set(r.id, { campaign: r.name, campaignId: r.campaign_id, subscriber: [r.first_name, r.last_name].filter(Boolean).join(" ") || r.email || "" });
  }

  return (
    <Pane open key={params.threadId} label={t({ id: "mail.email", message: "Email" })} top={<ThreadBar folder={folder} mute={{ mailboxId: mailbox.id, threadId: params.threadId, muted }} />}>
      <div className="flex w-full flex-1 flex-col px-1 md:px-0.5">
        <h1 className={threadTitle}>{last.subject || t({ id: "common.no_subject", message: "(no subject)" })}</h1>
        <p className="mt-1 mb-5 px-3 text-[13px] text-muted-foreground md:px-4">
          {t({ id: "thread.messages", message: plural(msgs.length, { one: "# message", other: "# messages" }) })},{" "}
          {t({ id: "thread.people", message: plural(people, { one: "# person", other: "# people" }) })}
        </p>
        {hasUnread && <MarkThreadRead mailboxId={mailbox.id} threadId={params.threadId} folder={folder} />}

        <div className="flex flex-col gap-1.5">
          {msgs.map((m) => {
            const files = (byMsg.get(m.id) ?? []).filter((a) => a.disposition !== "inline" || !a.content_id);
            const name = m.from_name || m.from_addr;
            return (
              <MessageCard
                key={m.id}
                mailboxId={mailbox.id}
                id={m.id}
                name={name}
                address={m.from_name ? m.from_addr : undefined}
                letters={initials(name)}
                mine={m.direction === "out"}
                recipients={recipients(m)}
                snippet={m.snippet}
                date={formatDate(m.date)}
                fullDate={formatDate(m.date, true)}
                starred={!!m.is_starred}
                files={files.length > 0}
                original={!!m.raw_key}
                open={m.id === last.id || !m.is_read}
                foldable={msgs.length > 1}
              >
                <MessageBody m={m} files={files} campaign={labels.get(m.id) ?? null} />
              </MessageCard>
            );
          })}
          {drafts.map((d) => (
            <ThreadDraft key={d.id} mailboxId={mailbox.id} draft={draftItem(d)} />
          ))}
        </div>

        <ThreadReply mailboxId={mailbox.id} userId={user.id} replyTo={lastIncoming.id} forward={last.id} draftId={url.searchParams.get("draft")} />
      </div>
    </Pane>
  );
}

function recipients(m: MessageRow) {
  const names = (json: string) => parseAddrs(json).map(formatAddr).join(", ");
  const cc = names(m.cc_json);
  const bcc = names(m.bcc_json);
  return [
    t({ id: "thread.to", message: `to ${names(m.to_json) || t({ id: "list.nobody", message: "nobody" })}` }),
    cc && t({ id: "thread.cc", message: `, cc ${cc}` }),
    bcc && t({ id: "thread.bcc", message: `, bcc ${bcc}` }),
  ].join("");
}

/** Whether an email asks for images from elsewhere. One kept in storage isn't read for this: it may. */
const hasRemoteImages = (m: MessageRow) => !!m.html_key || /(?:src|background)\s*=\s*["']?\s*(?:https?:)?\/\/|url\(\s*["']?\s*(?:https?:)?\/\//i.test(m.html_body ?? "");

function MessageBody({
  m,
  files,
  campaign,
}: {
  m: MessageRow;
  files: AttachmentRow[];
  /** A reply to a campaign: its name, and the subscriber who wrote it. */
  campaign: { campaign: string; campaignId: string; subscriber: string } | null;
}) {
  return (
    <>
      {campaign && (
        <p className="mb-4 flex items-center gap-2 rounded-xl bg-foreground/5 px-3 py-2 text-[13px]">
          <Megaphone className="size-4 shrink-0" aria-hidden="true" />
          {campaign.subscriber
            ? t({ id: "thread.campaign_reply_from", message: `Reply to ${campaign.campaign} from ${campaign.subscriber}` })
            : t({ id: "thread.campaign_reply", message: `Reply to ${campaign.campaign}` })}
        </p>
      )}
      {m.folder === "spam" && m.spam_reason && (
        <p className="mb-4 flex items-center gap-2 rounded-xl bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
          <OctagonAlert className="size-4 shrink-0" /> {t({ id: "thread.in_spam", message: `In spam: ${spamReason(m.spam_reason)}` })}
        </p>
      )}
      {m.html_body || m.html_key ? (
        <>
          <MailFrame src={`/body/${m.id}`} title={m.subject} adaptive={!!m.html_body && !htmlHasOwnColors(m.html_body)} />
          {hasRemoteImages(m) && (
            <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
              <ImageOff className="size-4 shrink-0" aria-hidden="true" />
              {t({ id: "thread.images_blocked", message: "Remote images are blocked to protect your privacy." })}
              <a href={`/body/${m.id}?images=1`} target="_blank" rel="noopener" className="-mx-1.5 rounded-md px-1.5 py-0.5 font-medium text-foreground transition-colors hover:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-violet">
                {t({ id: "thread.open_with_images", message: "Open with images" })}
              </a>
            </p>
          )}
        </>
      ) : (
        <pre className="max-w-[75ch] font-sans text-[15px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text_body ?? ""}</pre>
      )}

      {files.length > 0 && (
        <ul className="mt-5 flex flex-wrap gap-2">
          {files.map((a) => {
            const image = a.content_type.startsWith("image/");
            const viewable = /^(image\/|application\/pdf|text\/plain)/.test(a.content_type);
            return (
              <li key={a.id} className="relative flex w-72 max-w-full items-center gap-3 rounded-xl bg-foreground/5 p-2 transition-colors hover:bg-foreground/9">
                {image ? (
                  <img src={`/attachments/${a.id}?inline=1`} alt="" loading="lazy" className="size-11 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-lg bg-foreground/10 text-[10px] font-bold text-muted-foreground uppercase">
                    {(a.filename.split(".").pop() ?? "file").slice(0, 4)}
                  </span>
                )}
                <span className="min-w-0 flex-1 text-[13px]">
                  {/* The whole tile opens it (or downloads what a browser can't show); the arrow always downloads. */}
                  <a
                    href={`/attachments/${a.id}${viewable ? "?inline=1" : ""}`}
                    {...(viewable && { target: "_blank", rel: "noopener" })}
                    title={a.filename}
                    className="block truncate font-medium outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:outline-2 focus-visible:after:outline-violet"
                  >
                    {a.filename}
                  </a>
                  <span className="block text-xs text-muted-foreground">{formatBytes(a.size)}</span>
                </span>
                <IconButton size="sm" href={`/attachments/${a.id}`} label={t({ id: "thread.download", message: "Download" })} className="relative">
                  <Download />
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
