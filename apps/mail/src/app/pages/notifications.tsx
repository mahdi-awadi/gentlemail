import { env } from "cloudflare:workers";
import type { RequestInfo } from "rwsdk/worker";
import { Shell } from "@/app/components/shell";
import { listMailboxAddressesForUser } from "@/lib/db";
import { defaultRule, getPrefs, getRules, listDevices } from "@/lib/notifications";
import { formatDate } from "@/lib/util";
import { NotificationsView } from "./notifications-views";

/* ---------- /account/notifications: the signed-in person's devices and what they're told about ---------- */

export async function NotificationsPage({ ctx, request }: RequestInfo) {
  const user = ctx.user!;
  const [devices, prefs, rules, mailboxes] = await Promise.all([listDevices(user.id), getPrefs(user.id), getRules(user.id), listMailboxAddressesForUser(user)]);
  // An admin sees every mailbox, but is only told about those they're a member of until they choose.
  const memberOf = new Set(
    (await env.DB.prepare("SELECT mailbox_id FROM effective_members WHERE user_id = ?").bind(user.id).all<{ mailbox_id: string }>()).results.map((r) => r.mailbox_id),
  );
  // Opened from a mailbox's settings: that mailbox's card comes first.
  const first = new URL(request.url).searchParams.get("mailbox");
  const ordered = [...mailboxes].sort((a, b) => Number(b.id === first) - Number(a.id === first));
  return (
    <Shell open user={user} folder="notifications">
      <NotificationsView
        email={user.email}
        devices={devices.map((d) => ({
          id: d.id,
          label: d.label,
          active: !!d.active,
          lastSentAt: d.last_sent_at ? formatDate(d.last_sent_at) : null,
          lastError: d.last_error,
          createdAt: formatDate(d.created_at),
        }))}
        prefs={prefs}
        mailboxes={ordered.map((m) => ({ id: m.id, address: m.address, rule: rules.get(m.id) ?? defaultRule(memberOf.has(m.id)) }))}
      />
    </Shell>
  );
}
