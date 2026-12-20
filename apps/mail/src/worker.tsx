import { exportListCsv } from "@/app/pages/list-csv";
import {
  deleteSubscriberHandler,
  listHandler as listApiHandler,
  listsHandler,
  patchSubscriberHandler,
  putSubscribersHandler,
  subscriberHandler,
  subscribersHandler,
} from "@/app/api-lists";
import { purgeDeletedDrafts, purgeOrphanDraftFiles } from "@/lib/drafts";
import { WorkerEntrypoint } from "cloudflare:workers";
import { layout, render, route } from "rwsdk/router";
import { defineApp, requestInfo, type RequestInfo } from "rwsdk/worker";
import type { I18n } from "@lingui/core";
import { followRequestZone, zoneFrom } from "@/lib/timezone";
import { chooseLocale, createI18n, followRequestI18n, isLocale, localeCookie, localeFromCookie } from "@/lib/i18n";

import { Document } from "@/app/document";
import { setCommonHeaders } from "@/app/headers";
import { googleLogin } from "@/app/google";
import { checkOrigin, cors, redirect, requireSignedIn, requireUser } from "@/app/http";
import { pageNotFound, requireAdmin, requireCampaigns, requireFolder, requireMailbox, requireRecord, requireThread } from "@/app/access";
import { AdminMailboxPage, AdminPage } from "@/app/pages/admin";
import { AdminDomainPage } from "@/app/pages/domains";
import { Button } from "@/app/components/ui/button";
import { SignOutForm } from "@/app/components/push";
import { AuthCard, LoginPage, LoginVerifyPage, SetupPage, loginAction, loginVerifyAction, logoutAction, setupAction } from "@/app/pages/auth";
import { SecurityPage } from "@/app/pages/security";
import { ComposePage, SettingsPage } from "@/app/pages/compose";
import { DraftsPage } from "@/app/pages/drafts";
import { ListPage, ListsPage } from "@/app/pages/lists";
import { CampaignSettingsPage } from "@/app/pages/campaign-settings";
import { ConfirmPage, SubscribePage, confirmPost, ThanksPage, UnsubscribePage, subscribePost, unsubscribePost } from "@/app/pages/list-pages";
import { purgeOldRequests } from "@/lib/list-pages";
import { purgeRateCounts } from "@/lib/rate-limit";
import { CampaignPage, CampaignsPage } from "@/app/pages/campaigns";
import { attachmentHandler, bodyHandler, campaignImageHandler, openHandler, rawHandler, signatureLogoHandler } from "@/app/pages/files";
import { FolderPage, MailLayout } from "@/app/pages/mail-layout";
import { ThreadPage } from "@/app/pages/mailbox";
import { type User, getUserFromRequest } from "@/lib/auth";
import { listMailboxesForUser } from "@/lib/db";
import { handleInbound } from "@/lib/inbound";
import { retryDueDeliveries } from "@/lib/webhooks";
import { rearmCampaigns } from "@/lib/campaign-sender";
import { purgeOldSpam } from "@/lib/spam";
import type { Theme } from "@/lib/theme";
import {
  apiNotFound,
  attachmentApiHandler,
  listHandler,
  mailboxesHandler,
  messageActionHandler,
  messageHandler,
  sendHandler,
} from "@/app/api";
import { DevelopersPage, WebhookPage } from "@/app/pages/developers";
import { mcpHandler } from "@/app/mcp";
import { manifestHandler } from "@/app/manifest";
import { NotificationsPage } from "@/app/pages/notifications";
import {
  AuthorizePage,
  authorizationServerMetadata,
  authorizeAction,
  protectedResourceMetadata,
  registerHandler,
  revokeHandler,
  tokenHandler,
} from "@/app/pages/oauth";
import { purgeExpiredOAuth } from "@/lib/oauth";
import { checkForUpdates } from "@/lib/updates";
import { t } from "@lingui/core/macro";

// The campaign sender (one Durable Object per campaign) is exported from the Worker's entry module.
export { CampaignSender } from "@/lib/campaign-sender";

export type AppContext = {
  user: User | null;
  i18n: I18n;
  /** A page can choose the theme itself: the public list pages follow the visitor's device. */
  theme?: Theme;
};

// Translations follow the request being answered (lib/i18n.ts).
followRequestI18n(() => requestInfo.ctx.i18n ?? createI18n("en"));
// So do dates, in the reader's time zone (lib/timezone.ts).
followRequestZone(() => zoneFrom(requestInfo.request.headers.get("Cookie")));

async function home({ ctx }: RequestInfo) {
  const boxes = await listMailboxesForUser(ctx.user!);
  if (boxes.length) return redirect(`/mb/${boxes[0].id}/inbox`);
  return redirect(ctx.user!.role === "admin" ? "/admin" : ctx.user!.managedDomain ? "/domain" : "/no-mailbox");
}

const app = defineApp([
  setCommonHeaders(),
  // Public images in campaign emails: answered before anyone is looked up, so they never read or set a cookie.
  route("/campaign-image/:campaignId/:fileId", { get: campaignImageHandler, head: campaignImageHandler }),
  route("/o/:token", { get: openHandler, head: openHandler }),
  checkOrigin,
  async ({ ctx, request, response }) => {
    ctx.user = await getUserFromRequest(request);
    ctx.i18n = createI18n(chooseLocale(ctx.user, request));
    // Signed in: this device's cookie follows the account (cleared for "Same as browser"), so its
    // sign-in page does too next time. Page loads only: a request that changes the language (the
    // user menu) sets the cookie itself.
    const saved = isLocale(ctx.user?.language) ? ctx.user.language : null;
    if (request.method === "GET" && ctx.user && localeFromCookie(request.headers.get("Cookie")) !== saved) {
      response.headers.append("Set-Cookie", localeCookie(saved, request));
    }
  },

  // Raw (non-HTML-document) endpoints
  route("/logout", { post: logoutAction }),
  // The web app manifest (install on a phone or computer; notifications on an iPhone need it).
  route("/manifest.webmanifest", { get: manifestHandler }),
  route("/attachments/:id", [requireUser, attachmentHandler]),
  route("/lists/:id/export.csv", [requireUser, requireCampaigns, exportListCsv]),
  route("/raw/:id", [requireUser, rawHandler]),
  route("/signature-logo/:mailboxId", [requireUser, signatureLogoHandler]),
  route("/body/:id", [requireUser, bodyHandler]),
  // Public API (API keys, no cookies). See src/app/api.ts.
  route("/api/v1/send", { post: sendHandler }),
  route("/api/v1/mailboxes", { get: mailboxesHandler }),
  route("/api/v1/messages", { get: listHandler }),
  route("/api/v1/messages/:id", { get: messageHandler, post: messageActionHandler }),
  route("/api/v1/attachments/:id", { get: attachmentApiHandler }),
  route("/api/v1/lists", { get: listsHandler }),
  route("/api/v1/lists/:id", { get: listApiHandler }),
  route("/api/v1/lists/:id/subscribers", { get: subscribersHandler, put: putSubscribersHandler }),
  route("/api/v1/lists/:id/subscribers/:subscriber", { get: subscriberHandler, patch: patchSubscriberHandler, delete: deleteSubscriberHandler }),
  route("/api/*", apiNotFound),
  // MCP for AI assistants (src/app/mcp.ts), and OAuth so they connect by signing in (src/app/pages/oauth.tsx).
  // These answer browser-based assistants too (CORS); they read tokens, never cookies.
  route("/mcp", cors("/mcp", ["GET", "POST"], mcpHandler)),
  route("/.well-known/oauth-protected-resource", cors("/.well-known/oauth-protected-resource", ["GET", "HEAD"], protectedResourceMetadata)),
  route("/.well-known/oauth-protected-resource/mcp", cors("/.well-known/oauth-protected-resource/mcp", ["GET", "HEAD"], protectedResourceMetadata)),
  route("/.well-known/oauth-authorization-server", cors("/.well-known/oauth-authorization-server", ["GET", "HEAD"], authorizationServerMetadata)),
  route("/oauth/register", cors("/oauth/register", ["POST"], registerHandler)),
  route("/oauth/token", cors("/oauth/token", ["POST"], tokenHandler)),
  route("/oauth/revoke", cors("/oauth/revoke", ["POST"], revokeHandler)),

  route("/login/google", { get: googleLogin }),
  route("/login/google/callback", { get: googleLogin }),
  render(Document, [
    route("/setup", { get: SetupPage, post: setupAction }),
    route("/login", { get: LoginPage, post: loginAction }),
    route("/login/verify", { get: LoginVerifyPage, post: loginVerifyAction }),
    route("/oauth/authorize", { get: AuthorizePage, post: authorizeAction }),
    // Public list pages, for anyone (no sign-in): subscribe, confirm, unsubscribe. See src/app/pages/list-pages.tsx.
    route("/l/confirm/:token", { get: ConfirmPage, post: confirmPost }),
    route("/l/:id/thanks", { get: ThanksPage }),
    route("/l/:id", { get: SubscribePage, post: subscribePost }),
    route("/u/:token", { get: UnsubscribePage, post: unsubscribePost }),
    // Open even when two-step is required and not set up yet: it's where it gets set up.
    route("/account/security", [requireSignedIn, SecurityPage]),
    route("/account/notifications", [requireUser, NotificationsPage]),
    route("/", [requireUser, home]),
    route("/no-mailbox", [
      requireUser,
      () => (
        <AuthCard title={t({ id: "nomailbox.title", message: "No mailbox yet" })}>
          <p className="text-sm text-muted-foreground">{t({ id: "nomailbox.body", message: "Ask an admin to give you access to a mailbox, then sign in again." })}</p>
          <SignOutForm className="mt-5">
            <Button variant="outline" className="w-full">
              {t({ id: "menu.logout", message: "Log out" })}
            </Button>
          </SignOutForm>
        </AuthCard>
      ),
    ]),

    // Pages. Their forms call server functions (src/app/actions), which rwsdk
    // posts to the page URL itself; each function checks access on its own too.
    // Admin's tabs: Domains (also /admin), Users, Mailboxes, then the API tabs, and Updates last.
    route("/domain", [requireUser, (ri) => ri.ctx.user?.managedDomain ? AdminPage(ri, "mailboxes") : redirect("/")]),
    route("/admin", [requireAdmin, (ri) => AdminPage(ri, "domains")]),
    route("/admin/domains", [requireAdmin, (ri) => AdminPage(ri, "domains")]),
    route("/admin/users", [requireAdmin, (ri) => AdminPage(ri, "users")]),
    route("/admin/mailboxes", [requireAdmin, (ri) => AdminPage(ri, "mailboxes")]),
    route("/admin/updates", [requireAdmin, (ri) => AdminPage(ri, "updates")]),
    route("/admin/api", [requireAdmin, DevelopersPage]),
    route("/admin/api/:tab", [requireAdmin, DevelopersPage]),
    route("/admin/webhooks/:id", [requireAdmin, requireRecord("webhooks", "webhook"), WebhookPage]),
    route("/admin/domains/:id", [requireAdmin, requireRecord("domains", "domain"), AdminDomainPage]),
    route("/admin/mailboxes/:id", [requireAdmin, requireRecord("mailboxes", "mailbox"), (ri) => AdminMailboxPage(ri, "details")]),
    route("/admin/mailboxes/:id/signature", [requireAdmin, requireRecord("mailboxes", "mailbox"), (ri) => AdminMailboxPage(ri, "signature")]),
    route("/admin/mailboxes/:id/access", [requireAdmin, requireRecord("mailboxes", "mailbox"), (ri) => AdminMailboxPage(ri, "access")]),
    route("/admin/users/:id", [requireAdmin, () => redirect("/admin/users")]),

    // Lists people subscribe to: admins, and people an admin gave the Campaigns right.
    route("/lists", [requireCampaigns, ListsPage]),
    route("/lists/:id", [requireCampaigns, requireRecord("lists", "list"), ListPage]),
    route("/campaigns/settings", [requireAdmin, (ri) => CampaignSettingsPage(ri, "senders")]),
    route("/campaigns/settings/sending", [requireAdmin, (ri) => CampaignSettingsPage(ri, "sending")]),
    route("/campaigns/settings/senders", [requireAdmin, (ri) => CampaignSettingsPage(ri, "senders")]),
    route("/campaigns/settings/do-not-send", [requireAdmin, (ri) => CampaignSettingsPage(ri, "do-not-send")]),
    // Campaigns: the same people as lists.
    route("/campaigns", [requireCampaigns, CampaignsPage]),
    route("/campaigns/:id", [requireCampaigns, requireRecord("campaigns", "campaign"), CampaignPage]),

    route("/mb/:mailboxId/compose", [requireUser, requireMailbox, ComposePage]),
    route("/mb/:mailboxId/settings", [requireUser, requireMailbox, (ri) => SettingsPage(ri, "signature")]),
    route("/mb/:mailboxId/settings/blocked", [requireUser, requireMailbox, (ri) => SettingsPage(ri, "blocked")]),
    route("/mb/:mailboxId/settings/trusted", [requireUser, requireMailbox, (ri) => SettingsPage(ri, "trusted")]),
    route("/mb/:mailboxId/drafts", [requireUser, requireMailbox, DraftsPage]),
    // The list and the open email share a layout, so the list stays while emails open beside it.
    layout(MailLayout, [
      route("/mb/:mailboxId/thread/:threadId", [requireUser, requireMailbox, requireThread, ThreadPage]),
      route("/mb/:mailboxId/:folder", [requireUser, requireMailbox, requireFolder, FolderPage]),
    ]),

    // Anything else: "Page not found" (signed in or not).
    route("/*", pageNotFound),
  ]),
]);

import { forwardCopy } from "./lib/forward-copy";

/**
 * Worker entrypoint: HTTP goes to the rwsdk app, inbound mail (Email Routing
 * catch-all → this Worker) is parsed and stored in D1 + R2.
 */
export default class MailWorker extends WorkerEntrypoint<Env> {
  async email(message: ForwardableEmailMessage) {
    try {
      await handleInbound(message);
    } catch (err) {
      console.error("inbound mail failed", err);
      // Temporary failure → sending server will retry later.
      message.setReject("451 4.3.0 Temporary failure, please retry");
      return;
    }
    await forwardCopy(message, (this.env as { FORWARD_COPIES?: string }).FORWARD_COPIES);
  }

  /** Cron (every minute): retry due webhook deliveries; every 5 minutes, wake campaigns whose next batch is overdue; once an hour, purge old spam, uploads no draft holds, expired sign-in tokens, unclicked list confirmations and old rate counts, and once a day look for a new GentleMail. */
  async scheduled(controller: ScheduledController) {
    await retryDueDeliveries();
    await purgeDeletedDrafts(controller.scheduledTime);
    if (new Date(controller.scheduledTime).getUTCMinutes() % 5 === 0) {
      await rearmCampaigns(controller.scheduledTime);
    }
    if (new Date(controller.scheduledTime).getUTCMinutes() === 0) {
      await purgeOldSpam();
      await purgeOrphanDraftFiles(controller.scheduledTime);
      await purgeExpiredOAuth();
      await purgeOldRequests();
      await purgeRateCounts();
      await checkForUpdates();
    }
  }

  override async fetch(request: Request) {
    return app.fetch(request, this.env, this.ctx);
  }
}
