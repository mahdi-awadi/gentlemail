import { env } from "cloudflare:workers";
import type { RequestInfo } from "rwsdk/worker";
import { Composer } from "@/app/components/composer";
import { ToPanelButton } from "@/app/components/compose-dock";
import { PageHeader, Shell } from "@/app/components/shell";
import { Button } from "@/app/components/ui/button";
import { Bell, Shield } from "lucide-react";
import { MailboxSettingsTabs, type MailboxSettingsTab, NameSignatureView, SenderRulesView } from "@/app/pages/mailbox-settings-views";
import { missing } from "@/app/pages/errors";
import { redirect } from "@/app/http";
import type { SenderRule } from "@/lib/spam";
import { getMailboxForUser } from "@/lib/db";
import { loadComposer } from "@/lib/composer";
import { logoUrl, signatureLook } from "@/lib/signature";
import { t } from "@lingui/core/macro";

export async function ComposePage(ri: RequestInfo) {
  const { params, ctx, request } = ri;
  const user = ctx.user!;
  const mailbox = await getMailboxForUser(user, params.mailboxId);
  if (!mailbox) return missing(ri, "mailbox");
  const url = new URL(request.url);
  const q = (k: string) => url.searchParams.get(k);
  const draftId = q("draft");
  const load = await loadComposer(user, mailbox, { draftId, reply: q("reply"), forward: q("forward"), all: q("all") === "1", to: q("to") });
  // Sent or discarded since the link was made. Not while the page is drawn again after Send, which
  // deleted it: the action's own redirect (to Sent, or the conversation) comes next.
  if (!load.ok) return ri.isAction ? <Shell user={user} mailboxId={mailbox.id}>{null}</Shell> : redirect(`/mb/${mailbox.id}/${draftId ? "drafts" : "inbox"}`);
  const data = load.data;
  // Reply opens the reply already being written in this conversation, rather than a second one.
  if (!draftId && data.draft.id) return redirect(`/mb/${mailbox.id}/compose?draft=${data.draft.id}`);

  return (
    <Shell user={user} mailboxId={mailbox.id}>
      <PageHeader
        title={
          data.mode === "reply"
            ? t({ id: "composer.title_reply", message: "Reply" })
            : data.mode === "forward"
              ? t({ id: "composer.title_forward", message: "Forward" })
              : t({ id: "composer.title_new", message: "New message" })
        }
      >
        <ToPanelButton mailboxId={mailbox.id} />
      </PageHeader>
      <div className="w-full max-w-5xl">
        <Composer data={data} userId={user.id} />
      </div>
    </Shell>
  );
}

/* ---------- Mailbox settings ---------- */

/** The mailbox's settings for the people who use it, a tab at a time, each its own address. */
export async function SettingsPage(ri: RequestInfo, tab: MailboxSettingsTab) {
  const { params, ctx } = ri;
  const user = ctx.user!;
  const mailbox = await getMailboxForUser(user, params.mailboxId);
  if (!mailbox) return missing(ri, "mailbox");
  const { results: rules } = await env.DB.prepare("SELECT * FROM sender_rules WHERE mailbox_id = ? ORDER BY created_at DESC")
    .bind(mailbox.id)
    .all<SenderRule>();
  const blocked = rules.filter((r) => r.kind === "block");
  const trusted = rules.filter((r) => r.kind === "allow");

  return (
    <Shell user={user} mailboxId={mailbox.id} folder="settings">
      <PageHeader title={t({ id: "settings.title", message: "Mailbox settings" })} sub={mailbox.address}>
        <Button variant="outline" size="sm" asChild>
          <a href={`/account/notifications?mailbox=${mailbox.id}`}>
            <Bell /> {t({ id: "settings.notifications", message: "Notifications" })}
          </a>
        </Button>
        {user.role === "admin" && (
          <Button variant="outline" size="sm" asChild>
            <a href={`/admin/mailboxes/${mailbox.id}/access`}>
              <Shield /> {t({ id: "settings.admin", message: "Mailbox access" })}
            </a>
          </Button>
        )}
      </PageHeader>
      <MailboxSettingsTabs id={mailbox.id} tab={tab} blocked={blocked.length} trusted={trusted.length} />
      <div className="max-w-3xl">
        {tab === "signature" ? (
          <NameSignatureView id={mailbox.id} name={mailbox.display_name} look={signatureLook(mailbox, logoUrl(mailbox))} />
        ) : (
          <SenderRulesView id={mailbox.id} kind={tab} rules={tab === "blocked" ? blocked : trusted} />
        )}
      </div>
    </Shell>
  );
}
