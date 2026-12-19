import { changePassword } from "@/app/actions/security";
import { PasswordInput } from "@/app/components/password-input";
import { ActionForm } from "@/app/components/action-form";
import { Field } from "@/app/components/section";
import { env } from "cloudflare:workers";
import { SignOutForm } from "@/app/components/push";
import type { RequestInfo } from "rwsdk/worker";
import { targetNames } from "@/app/components/access-summary";
import { Connections } from "@/app/components/connections";
import { MfaPanel } from "@/app/components/mfa-panel";
import { PageHeader, Shell, flashFrom } from "@/app/components/shell";
import { Section } from "@/app/components/section";
import { redirect, safeNext } from "@/app/http";
import { AuthCard } from "@/app/pages/auth-views";
import { type Grant, listActiveGrants, listActiveListGrants, listConnections } from "@/lib/apikeys";
import { isMfaRequired, recoveryCodesLeft } from "@/lib/mfa";
import { publicUrl } from "@/lib/webhooks";
import { readerZone } from "@/lib/timezone";
import { dateLocale } from "@/lib/util";
import { t } from "@lingui/core/macro";

/* ---------- /account/security: the signed-in person's own two-step verification ---------- */

/** Names of the domains and mailboxes these grants are on, and nothing else. */
async function namesFor(grants: Grant[]) {
  const ids = (type: string) => JSON.stringify([...new Set(grants.filter((g) => g.target_type === type).map((g) => g.target_id))]);
  const [domains, mailboxes] = await Promise.all([
    env.DB.prepare("SELECT id, name FROM domains WHERE id IN (SELECT value FROM json_each(?))").bind(ids("domain")).all<{ id: string; name: string }>(),
    env.DB.prepare("SELECT id, address FROM mailboxes WHERE id IN (SELECT value FROM json_each(?))")
      .bind(ids("mailbox"))
      .all<{ id: string; address: string }>(),
  ]);
  return targetNames({ domains: domains.results, mailboxes: mailboxes.results });
}

const quietLink = "cursor-pointer rounded-md px-1.5 py-1 -mx-1.5 font-medium text-foreground transition-colors hover:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-violet";

export async function SecurityPage({ ctx, request }: RequestInfo) {
  const user = ctx.user!;
  // Required and not set up: always on the way somewhere (see below), to the mail by default.
  const url = new URL(request.url);
  if (user.mustSetUpMfa && !url.searchParams.has("next")) {
    url.searchParams.set("next", "/");
    return redirect(url.pathname + url.search);
  }
  const [row, codesLeft, required, connections, grants, listGrants, { results: lists }] = await Promise.all([
    env.DB.prepare("SELECT mfa_enabled_at FROM users WHERE id = ?").bind(user.id).first<{ mfa_enabled_at: number | null }>(),
    recoveryCodesLeft(user.id),
    isMfaRequired(),
    listConnections(user.id),
    listActiveGrants("connections", user.id),
    listActiveListGrants("connections", user.id),
    // List names only for someone who may hold list access: nobody else's page reads them.
    user.campaigns ? env.DB.prepare("SELECT id, name FROM lists").all<{ id: string; name: string }>() : Promise.resolve({ results: [] as { id: string; name: string }[] }),
  ]);
  const names = await namesFor(grants);
  // Sent here to set up required two-step verification from another page: go back there afterwards.
  const next = url.searchParams.get("next");
  const back = next ? safeNext(next) : null;

  const flash = flashFrom(request, { msg: ["recovery_used"], err: ["recovery_last"] });
  const on = !!row?.mfa_enabled_at;
  const panel = (
    <MfaPanel
      enabled={on}
      enabledAt={row?.mfa_enabled_at ? new Date(row.mfa_enabled_at).toLocaleDateString(dateLocale(), { dateStyle: "medium", timeZone: readerZone() ?? "UTC" }) : null}
      codesLeft={codesLeft}
      required={required}
      email={user.email}
      host={new URL(request.url).hostname}
      next={back ?? undefined}
    />
  );

  // On the way to somewhere else: only this, on a screen of its own. It stays this screen (`next` is in the
  // address) once two-step is on, so the recovery codes just made aren't lost when the page is drawn again.
  if (back)
    return (
      <AuthCard wide title={t({ id: "security.mfa_title", message: "Two-step verification" })} err={flash.err}>
        {flash.msg && (
          <p role="status" className="mb-5 rounded-xl bg-foreground/5 px-4 py-3 text-sm font-medium">
            {flash.msg}
          </p>
        )}
        {user.mustSetUpMfa && (
          <p className="mb-5 text-[15px] leading-relaxed">
            <span className="font-semibold">{t({ id: "security.required", message: "Your admin requires two-step verification." })}</span>{" "}
            {back === "/"
              ? t({ id: "security.required_mail", message: "Set it up below to open your mail." })
              : t({ id: "security.required_back", message: "Set it up below; then you go back to where you were." })}
          </p>
        )}
        <div className="peer">{panel}</div>
        <div className="mt-7 flex peer-has-data-codes:*:[a]:hidden flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[13px]">
          {/* SignOutForm: logging out here also turns this device's notifications off. */}
          <SignOutForm className="flex min-w-0 flex-wrap items-center gap-x-2 text-muted-foreground">
            <span className="truncate">{user.email}</span>
            <button type="submit" className={quietLink}>
              {t({ id: "menu.logout", message: "Log out" })}
            </button>
          </SignOutForm>
          {!user.mustSetUpMfa && (
            <a href={back} className={quietLink}>
              {!on
                ? t({ id: "security.not_now", message: "Not now" })
                : back === "/"
                  ? t({ id: "security.open_mail", message: "Open your mail" })
                  : t({ id: "security.continue", message: "Continue where you were" })}
            </a>
          )}
        </div>
      </AuthCard>
    );

  return (
    <Shell open user={user} folder="security" flash={flash}>
      <PageHeader title={t({ id: "security.title", message: "Security" })} sub={user.email} />
      <div className="grid gap-3">
        <Section
          raised
          title={t({ id: "security.mfa_title", message: "Two-step verification" })}
          description={
            required
              ? t({ id: "security.mfa_required", message: "Required for everyone on this server." })
              : t({ id: "security.mfa_recommended", message: "Recommended. Your admin may also require it." })
          }
        >
          {panel}
        </Section>
        <Section raised title={t({id:"security.change",message:"Change password"})}>
          <ActionForm action={changePassword} submitLabel={t({id:"security.change",message:"Change password"})}>
            <Field label={t({id:"security.current",message:"Current password"})}>
              <PasswordInput name="current" autoComplete="current-password" required />
            </Field>
            <Field label={t({id:"admin.new_password",message:"New password"})}>
              <PasswordInput name="password" autoComplete="new-password" required minLength={10} />
            </Field>
          </ActionForm>
        </Section>
        <Connections
          connections={connections}
          grants={grants}
          names={names}
          listGrants={listGrants}
          lists={new Map(lists.map((l) => [l.id, l.name]))}
          mcpUrl={`${publicUrl() || new URL(request.url).origin}/mcp`}
        />
      </div>
    </Shell>
  );
}
