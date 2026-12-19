import { env } from "cloudflare:workers";
import type { RequestInfo } from "rwsdk/worker";
import { PageTabs, type PageTab } from "@/app/components/page-tabs";
import { CampaignSendingTab } from "@/app/pages/campaign-sending-settings";
import { PageHeader, Shell } from "@/app/components/shell";
import { type BlockedRow, DoNotSendView } from "@/app/pages/campaign-settings-views";
import { pageWindow } from "@/lib/pages";
import { t } from "@lingui/core/macro";

export type CampaignSettingsTab = "senders" | "do-not-send" | "sending";

const HREF: Record<CampaignSettingsTab, string> = {
  senders: "/campaigns/settings/senders",
  "do-not-send": "/campaigns/settings/do-not-send",
  sending: "/campaigns/settings/sending",
};

/** Campaigns → Settings: how campaigns are sent. Admins only (the routes check; so does every action). */
export async function CampaignSettingsPage({ ctx, request }: RequestInfo, tab: CampaignSettingsTab) {
  const counts = await env.DB.prepare(
    "SELECT (SELECT COUNT(*) FROM senders WHERE status='verified') AS senders, (SELECT COUNT(*) FROM do_not_send) AS blocked",
  ).first<{ senders: number; blocked: number }>();
  const tabs: PageTab[] = [
    {
      href: HREF.senders,
      label: t({ id: "senders.title", message: "Senders" }),
      count: counts!.senders,
      active: tab === "senders",
    },
    {
      href: HREF["do-not-send"],
      label: t({ id: "do_not_send.title", message: "Do not send" }),
      count: counts!.blocked,
      active: tab === "do-not-send",
    },
    { href: HREF.sending, label: t({ id: "campaign_settings.sending_tab", message: "Sending" }), active: tab === "sending" },
  ];

  let body: React.ReactNode;
  if (tab === "sending") {
    body = await CampaignSendingTab();
  } else if (tab === "senders") {
    const { results } = await env.DB.prepare("SELECT email, name FROM senders WHERE status='verified' ORDER BY email").all<{
      email: string;
      name: string;
    }>();
    body = (
      <section>
        <p>
          {t({
            id: "senders.auto",
            message: "Active mailboxes on active domains are available as Cloudflare senders. Manage them in Admin → Mailboxes.",
          })}
        </p>
        <ul className="mt-4 divide-y">
          {results.map((s) => (
            <li key={s.email} className="py-3">
              {s.name} · {s.email}
            </li>
          ))}
        </ul>
      </section>
    );
  } else {
    const url = new URL(request.url);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 200);
    const like = `%${q.toLowerCase().replace(/[\\%_]/g, "\\$&")}%`;
    const where = q ? "WHERE email LIKE ? ESCAPE '\\'" : "";
    const total = q
      ? ((await env.DB.prepare(`SELECT COUNT(*) AS n FROM do_not_send ${where}`).bind(like).first<{ n: number }>())?.n ?? 0)
      : counts!.blocked;
    const w = pageWindow(total, url.searchParams.get("page"));
    const stmt = env.DB.prepare(
      `SELECT email, reason, detail, created_at FROM do_not_send ${where} ORDER BY created_at DESC, email LIMIT ? OFFSET ?`,
    );
    const { results } = await (q ? stmt.bind(like, w.size, w.offset) : stmt.bind(w.size, w.offset)).all<BlockedRow>();
    body = <DoNotSendView rows={results} total={total} q={q} page={w.page} pages={w.pages} />;
  }

  return (
    <Shell user={ctx.user!} folder="campaign-settings">
      <PageHeader
        title={t({ id: "campaign_settings.title", message: "Campaign settings" })}
        sub={t({
          id: "campaign_settings.sub",
          message: "How campaigns and confirmation emails are sent. Only admins see this page.",
        })}
      />
      <PageTabs
        tabs={tabs}
        label={t({ id: "campaign_settings.sections", message: "Campaign settings sections" })}
        className="mb-6"
      />
      {body}
    </Shell>
  );
}
