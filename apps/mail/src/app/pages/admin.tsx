import { domainMembers } from "@/lib/domain-members";
import { env } from "cloudflare:workers";
import { Plus } from "lucide-react";
import type { RequestInfo } from "rwsdk/worker";
import {
  createDomain, createMailbox,
  createUserAction,
  deleteUserAction,
  updateUserAction,
} from "@/app/actions/admin";
import { ActionSwitch, ConfirmAction, FormDialog } from "@/app/components/action-form";
import { resetUserMfaAction, setRequireMfaAction } from "@/app/actions/security";
import { isMfaRequired } from "@/lib/mfa";
import { isUpdateCheckOn } from "@/lib/updates";
import { UpdateCheck } from "@/app/components/update-check";
import { FormSelect } from "@/app/components/form-select";
import { cn } from "@/lib/utils";
import { Field, StatusBadge } from "@/app/components/section";
import { logoUrl, signatureLook } from "@/lib/signature";
import { PageHeader, Shell } from "@/app/components/shell";
import { Button } from "@/app/components/ui/button";
import { Checkbox } from "@/app/components/ui/checkbox";
import { Input } from "@/app/components/ui/input";
import { PasswordInput } from "@/app/components/password-input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/components/ui/table";
import { missing } from "@/app/pages/errors";
import { DomainsGrid, listDomainsWithCounts } from "@/app/pages/domains";
import { AdminTabs, adminSub, adminTabs } from "@/app/pages/developers";
import { BottomBar, TabHeading, itemCard, tableCard } from "@/app/components/bottom-bar";
import { CheckList } from "@/app/components/check-list";
import { type AdminMailboxTab, AdminMailboxTabs, MailboxAccessView, MailboxDetailsView, MailboxSignatureView, type MailboxUser } from "@/app/pages/admin-mailbox-views";
import { EmptyState, NoDomainArt, NoMailboxArt } from "@/app/components/empty-state";
import { type Mailbox, domainOf } from "@/lib/db";
import { t } from "@lingui/core/macro";

type UserRow = { managed_domain_id: string | null; id: string; email: string; name: string; role: string; created_at: number; mfa_enabled_at: number | null; can_campaign: number };

/** Called while rendering, so the names are in the reader's language. */
const roles = () => [
  { value: "member", label: t({ id: "admin.member", message: "Member" }), hint: "" },
  { value: "domain", label: t({ id: "admin.domainAdmin", message: "Domain admin" }), hint: "" },
  { value: "admin", label: t({ id: "admin.admin", message: "Admin" }), hint: "" },
];

/* ---------- Overview: domains, mailboxes, users ---------- */

/** Admin's tabs Domains (/admin and /admin/domains), Users, Mailboxes, and the last one, Updates. The API tabs are in developers.tsx. */
export type AdminSection = "domains" | "users" | "mailboxes" | "updates";

export async function AdminPage({ ctx }: RequestInfo, section: AdminSection = "domains") {
  const user = ctx.user!;
  const scope = user.managedDomain ?? null;
  const [{ results: mailboxes }, { results: users }, { results: members }, domains, mfaRequired, updateCheck, { tabs }] = await Promise.all([
    env.DB.prepare(
      `SELECT m.*,
        (SELECT COUNT(*) FROM messages x WHERE x.mailbox_id = m.id) AS total,
        (SELECT GROUP_CONCAT(u.name, ', ') FROM effective_members mm JOIN users u ON u.id = mm.user_id WHERE mm.mailbox_id = m.id) AS member_names
       FROM mailboxes m WHERE ?1 IS NULL OR substr(m.address,instr(m.address,'@')+1)=?1 COLLATE NOCASE ORDER BY m.address`,
    ).bind(scope).all<Mailbox & { total: number; member_names: string | null }>(),
    env.DB.prepare("SELECT id, email, name, role, created_at, mfa_enabled_at, can_campaign, managed_domain_id FROM users WHERE ? IS NULL ORDER BY created_at").bind(scope).all<UserRow>(),
    env.DB.prepare("SELECT mailbox_id, user_id FROM mailbox_members WHERE ? IS NULL").bind(scope).all<{ mailbox_id: string; user_id: string }>(),
    listDomainsWithCounts(),
    isMfaRequired(),
    isUpdateCheckOn(),
    scope ? {tabs: []} : adminTabs(section),
  ]);
  const usable = domains.filter((d) => d.active && (!scope || scope === d.name));
  const memberUsers = users.filter((u) => u.role !== "admin" && !u.managed_domain_id);
  const mailboxItems = mailboxes.map((m) => ({ value: m.id, label: m.address, sub: m.display_name }));
  const accessOf = (uid: string) => new Set(members.filter((x) => x.user_id === uid).map((x) => x.mailbox_id));

  const userFields = (u?: UserRow) => (
    <>
      {u && <input type="hidden" name="id" value={u.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t({ id: "admin.name", message: "Name" })}>
          <Input name="name" defaultValue={u?.name} required autoFocus />
        </Field>
        <Field label={t({ id: "admin.login_email", message: "Login email" })}>
          <Input name="email" type="email" defaultValue={u?.email} required={!!u} />
        </Field>
        <Field
          label={u ? t({ id: "admin.new_password", message: "New password" }) : t({ id: "admin.password", message: "Password" })}
          hint={u ? t({ id: "admin.password_keep", message: "Leave empty to keep the current one." }) : t({id:"admin.autoPassword",message:"Use at least 10 characters or leave blank to email a random password to a separate login email."})}
        >
          <PasswordInput name="password" minLength={10} autoComplete="new-password" />
        </Field>
        {!u && <Field label={t({id:"admin.newAddress",message:"Mailbox address to create"})}
          hint={t({id:"admin.useAddress",message:"Without a login email, the mailbox address becomes the login."})}>
          <Input type="email" name="address" required={!!scope} placeholder={`name@${scope || usable[0]?.name || "example.com"}`} />
        </Field>}
        {!scope && <>
        <Field label={t({ id: "admin.role", message: "Role" })} hint={u?.id === user.id ? t({ id: "admin.role_own", message: "You can't change your own role." }) : t({ id: "admin.role_hint", message: "Admins manage everything." })}>
          <FormSelect name="role" options={roles()} defaultValue={u?.managed_domain_id ? "domain" : u?.role ?? "member"} disabled={u?.id === user.id} aria-label={t({ id: "admin.role", message: "Role" })} />
        </Field>
        <Field label={t({id:"admin.managedDomain",message:"Domain for domain admins"})}
          hint={t({id:"admin.scopeHint",message:"Domain admins can open and manage every mailbox on this domain only. Member and campaign selections do not apply."})}>
          <FormSelect name="managed_domain_id" options={[{value:"none",label:t({id:"admin.pick_domain",message:"Pick a domain."})},...usable.map(d=>({value:d.id,label:d.name}))]} defaultValue={u?.managed_domain_id || "none"} />
        </Field>
        </>}
      </div>
      {!scope && <>
      <div className="grid gap-1.5">
        <span className="text-sm font-medium">{t({ id: "admin.mailboxes_they_can_open", message: "Mailboxes they can open" })}</span>
        <span className="-mt-1 text-xs text-muted-foreground">{t({ id: "admin.only_applies_members_admins", message: "Members can open the selected mailboxes. Admins can open every mailbox." })}</span>
        <CheckList name="mailboxes" items={mailboxItems} checked={u ? accessOf(u.id) : new Set()} empty={t({ id: "admin.no_mailboxes_yet", message: "No mailboxes yet." })} />
      </div>
      <label className="flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm">
        <Checkbox name="can_campaign" defaultChecked={!!u?.can_campaign} className="mt-0.5" />
        <span className="grid gap-0.5">
          <span className="font-medium">{t({ id: "admin.campaigns_right", message: "Lists and campaigns" })}</span>
          <span className="text-xs text-muted-foreground">
            {t({ id: "admin.campaigns_right_hint", message: "See and manage every list and its subscribers' details. Admins always can." })}
          </span>
        </span>
      </label>
      </>}
    </>
  );

  // Each tab's main button: right of the headline from md up, in the bar at the bottom on phones.
  const newDomain = (
    <FormDialog
      trigger={
        <Button>
          <Plus /> {t({ id: "admin.new_domain", message: "New domain" })}
        </Button>
      }
      title={t({ id: "admin.add_domain", message: "Add a domain" })}
      description={t({ id: "admin.youll_get_steps_connect", message: "You'll get the steps that connect it to Cloudflare Email next." })}
      action={createDomain}
      submitLabel={t({ id: "admin.add_domain_2", message: "Add domain" })}
    >
      <Field label={t({ id: "admin.domain_name", message: "Domain name" })}>
        <Input name="name" placeholder={t({ id: "admin.acme_com", message: "acme.com" })} required autoFocus />
      </Field>
    </FormDialog>
  );
  const newUser = (
    <FormDialog
      trigger={
        <Button>
          <Plus /> {t({ id: "admin.new_user", message: "New user" })}
        </Button>
      }
      title={t({ id: "admin.new_user", message: "New user" })}
      description={t({ id: "admin.they_sign_email_password", message: "Create a mailbox or assign an existing one. A separate login email is optional." })}
      action={createUserAction}
      submitLabel={t({ id: "admin.add_user", message: "Add user" })}
      wide
    >
      {userFields()}
    </FormDialog>
  );
  const newMailbox = (
    <FormDialog
      trigger={
        <Button disabled={!usable.length}>
          <Plus /> {t({ id: "admin.new_mailbox", message: "New mailbox" })}
        </Button>
      }
      title={t({ id: "admin.new_mailbox", message: "New mailbox" })}
      description={t({ id: "admin.mail_address_shows_up", message: "Mail to this address shows up here as soon as it's created." })}
      action={createMailbox}
      submitLabel={t({ id: "admin.create_mailbox", message: "Create mailbox" })}
      wide
    >
      <div className="grid gap-1.5">
        <span className="text-sm font-medium">{t({ id: "admin.address", message: "Address" })}</span>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
          <Input name="local" placeholder={t({ id: "admin.hello", message: "hello" })} required pattern="[A-Za-z0-9._+\-]+" aria-label={t({ id: "admin.name_before", message: "Name before the @" })} autoFocus />
          <span className="text-muted-foreground">@</span>
          <FormSelect
            name="domain"
            aria-label={t({ id: "admin.domain", message: "Domain" })}
            options={usable.map((d) => ({ value: d.name, label: d.name }))}
            defaultValue={usable[0]?.name}
          />
        </div>
      </div>
      <Field label={t({ id: "admin.sender_name", message: "Sender name" })} hint={t({ id: "admin.recipients_see_next_address", message: "Recipients see it next to the address." })}>
        <Input name="display_name" placeholder={t({ id: "admin.acme_support", message: "Acme Support" })} required />
      </Field>
      {!scope && <div className="grid gap-1.5">
        <span className="text-sm font-medium">{t({ id: "admin.who_can_use", message: "Who can use it" })}</span>
        <span className="-mt-1 text-xs text-muted-foreground">{t({ id: "admin.admins_always_can", message: "Admins always can." })}</span>
        <CheckList
          name="members"
          items={memberUsers.map((u) => ({ value: u.id, label: u.name, sub: u.email }))}
          checked={new Set()}
          empty={t({ id: "admin.no_members_yet_only", message: "No members yet. Only admins will see it." })}
        />
      </div>}
    </FormDialog>
  );

  if (scope) {
    const assignments = await domainMembers(scope);
    const people = [...new Map(assignments.map(({mailbox_id,...person}) => [person.id,person])).values()];
    return (
    <Shell user={user} folder="admin">
      <PageHeader title={scope}><div className="flex flex-wrap gap-2">{newUser}{newMailbox}</div></PageHeader>
      <div className="grid gap-6">
        {mailboxes.map(m => <details key={m.id} className="rounded-lg border p-4">
          <summary className="cursor-pointer font-medium">{m.address}</summary>
          <div className="mt-3 grid gap-3">
          <a className="font-medium underline" href={`/mb/${m.id}/inbox`}>{t({id:"admin.open_inbox",message:"Open inbox"})}</a>
          <MailboxDetailsView id={m.id} address={m.address} name={m.display_name} active={!!m.active} />
          <MailboxSignatureView id={m.id} look={signatureLook(m,logoUrl(m))} />
          <MailboxAccessView id={m.id} users={people.map(person => ({...person,member:Number(assignments.some(x => x.id===person.id && x.mailbox_id===m.id))}))} />
          </div>
        </details>)}
      </div>
    </Shell>
  );
  }

  return (
    <Shell user={user} folder="admin">
      <PageHeader title={t({ id: "admin.admin", message: "Admin" })} sub={adminSub()} />
      <AdminTabs tabs={tabs} />

      <div className="flex flex-col gap-6">
        {section === "domains" && (
          <div id="domains" className="min-w-0">
            <TabHeading
              title={t({ id: "admin.domains", message: "Domains" })}
              description={t({ id: "admin.every_domain_app_receives", message: "Every domain this app receives and sends mail for. Each must be a zone in the same Cloudflare account." })}
              action={newDomain}
            />
            {domains.length === 0 ? (
              <EmptyState
                art={<NoDomainArt />}
                title={t({ id: "admin.no_domains_title", message: "No domains yet." })}
                hint={t({ id: "admin.no_domains_hint", message: "Add one with New domain. It must be a zone in this Cloudflare account; you'll get the steps that connect it to Cloudflare Email next." })}
              />
            ) : (
              <DomainsGrid domains={domains} />
            )}
            <BottomBar className="*:w-full">{newDomain}</BottomBar>
          </div>
        )}
        {section === "users" && (
          <div id="users" className="min-w-0">
            <TabHeading
              title={t({ id: "admin.users", message: "Users" })}
              description={t({ id: "admin.members_only_see_mailboxes", message: "Members see assigned mailboxes. Domain admins see their domain and admins see every mailbox." })}
              action={newUser}
            />
            {mfaRequired || user.mfa ? (
              <label className={cn(itemCard, "mb-4 flex cursor-pointer items-start gap-3")}>
                <ActionSwitch action={setRequireMfaAction} id="require_mfa" checked={mfaRequired} label={t({ id: "admin.require_two_step_verification", message: "Require two-step verification for everyone" })} />
                <span className="text-sm">
                  <span className="block font-medium">{t({ id: "admin.require_two_step_verification", message: "Require two-step verification for everyone" })}</span>
                  <span className="block text-muted-foreground">
                    {mfaRequired
                      ? t({ id: "admin.require_on", message: "On: people without it must set it up before they can open their mail." })
                      : t({ id: "admin.require_off", message: "Off: each person can still turn it on for themselves in Security." })}
                  </span>
                </span>
              </label>
            ) : (
              // Turned on now, it would stop this admin too, at once.
              <div className={cn(itemCard, "mb-4 flex flex-wrap items-center justify-between gap-3 text-sm")}>
                <span className="min-w-0 flex-1 basis-64">
                  <span className="block font-medium">{t({ id: "admin.require_two_step_verification", message: "Require two-step verification for everyone" })}</span>
                  <span className="block text-muted-foreground">{t({ id: "admin.require_yours_first", message: "Set up your own first. Then you can require it for everyone without being stopped yourself." })}</span>
                </span>
                <Button variant="outline" asChild>
                  <a href={`/account/security?next=${encodeURIComponent("/admin/users")}`}>{t({ id: "admin.set_up_yours", message: "Set up yours" })}</a>
                </Button>
              </div>
            )}
            {/* The table is the card; the area around it stays the page. */}
            <div className={tableCard}>
              <Table pin={1}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t({ id: "admin.name", message: "Name" })}</TableHead>
                    <TableHead>{t({ id: "admin.login_email", message: "Login email" })}</TableHead>
                    <TableHead>{t({ id: "admin.role", message: "Role" })}</TableHead>
                    <TableHead>{t({ id: "admin.two_step", message: "Two-step" })}</TableHead>
                    <TableHead>{t({ id: "admin.mailboxes", message: "Mailboxes" })}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((u) => {
                    const access = accessOf(u.id);
                    return (
                      <TableRow key={u.id}>
                        <TableCell className="font-medium">
                          {u.name}
                          {u.id === user.id && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{t({ id: "admin.you", message: "(you)" })}</span>}
                        </TableCell>
                        <TableCell>{u.email}</TableCell>
                        <TableCell>
                          <StatusBadge on={u.role === "admin"} onLabel={t({ id: "admin.admin", message: "Admin" })} offLabel={u.managed_domain_id ? t({id:"admin.domainAdmin",message:"Domain admin"}) : t({ id: "admin.member", message: "Member" })} />
                        </TableCell>
                        <TableCell>
                          <StatusBadge on={!!u.mfa_enabled_at} onLabel={t({ id: "admin.on", message: "On" })} offLabel={t({ id: "admin.off", message: "Off" })} />
                        </TableCell>
                        <TableCell className="text-muted-foreground">{u.role === "admin" ? t({ id: "admin.all", message: "All" }) : u.managed_domain_id ? domains.find(d=>d.id===u.managed_domain_id)?.name : access.size}</TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <FormDialog
                            trigger={
                              <Button variant="ghost" size="sm">
                                {t({ id: "admin.edit", message: "Edit" })}
                              </Button>
                            }
                            title={t({ id: "admin.edit_user", message: `Edit ${u.name}` })}
                            description={t({ id: "admin.changing_password_signs_them", message: "Changing the password signs them out on other devices." })}
                            action={updateUserAction}
                            submitLabel={t({ id: "admin.save_changes", message: "Save changes" })}
                            wide
                          >
                            {userFields(u)}
                          </FormDialog>
                          {u.id !== user.id && !!u.mfa_enabled_at && (
                            <ConfirmAction
                              trigger={
                                <Button variant="ghost" size="sm">
                                  {t({ id: "admin.reset_two_step", message: "Reset two-step" })}
                                </Button>
                              }
                              title={t({ id: "admin.reset_title", message: `Reset two-step verification for ${u.name}?` })}
                              description={t({ id: "admin.someone_who_lost_their", message: "For someone who lost their phone and their recovery codes. Two-step is turned off and they're signed out everywhere; they sign in with their password and set it up again." })}
                              confirmLabel={t({ id: "admin.reset_two_step", message: "Reset two-step" })}
                              action={resetUserMfaAction}
                              args={[u.id]}
                            />
                          )}
                          {u.id !== user.id && (
                            <ConfirmAction
                              trigger={
                                <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive">
                                  {t({ id: "admin.remove", message: "Remove" })}
                                </Button>
                              }
                              title={t({ id: "admin.remove_title", message: `Remove ${u.name}?` })}
                              description={t({ id: "admin.they_lose_access_straight", message: "They lose access straight away. Mailboxes and mail are kept." })}
                              confirmLabel={t({ id: "admin.remove_user", message: "Remove user" })}
                              action={deleteUserAction}
                              args={[u.id]}
                            />
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            <BottomBar className="*:w-full">{newUser}</BottomBar>
          </div>
        )}
        {section === "mailboxes" && (
          <div id="mailboxes" className="min-w-0">
            <TabHeading
              title={t({ id: "admin.mailboxes", message: "Mailboxes" })}
              description={t({ id: "admin.addresses_receive_send_mail", message: "Addresses that receive and send mail. Each one can be shared with several users." })}
              action={newMailbox}
            />
            {mailboxes.length === 0 ? (
              <EmptyState
                art={<NoMailboxArt />}
                title={t({ id: "admin.no_mailboxes_title", message: "No mailboxes yet." })}
                hint={
                  usable.length
                    ? t({ id: "admin.no_mailboxes_hint", message: "Create one with New mailbox, then choose who can use it. Mail to its address shows up as soon as it's created." })
                    : t({ id: "admin.no_mailboxes_need_domain", message: "Add an active domain in the Domains tab first, then create mailboxes on it here." })
                }
              />
            ) : (
              <>
                {!usable.length && <p className="mb-4 text-sm text-muted-foreground">{t({ id: "admin.add_active_domain_before", message: "Add an active domain before creating mailboxes." })}</p>}
                {/* The table is the card; the area around it stays the page. */}
                <div className={tableCard}>
                {/* No pinned column: addresses are long, pinned they would hide the columns scrolling under them. */}
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t({ id: "admin.address", message: "Address" })}</TableHead>
                      <TableHead>{t({ id: "admin.sender_name", message: "Sender name" })}</TableHead>
                      <TableHead>{t({ id: "admin.access", message: "Access" })}</TableHead>
                      <TableHead className="text-right">{t({ id: "admin.messages", message: "Messages" })}</TableHead>
                      <TableHead>{t({ id: "admin.status", message: "Status" })}</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {mailboxes.map((m) => (
                      <TableRow key={m.id}>
                        <TableCell>
                          <a href={`/mb/${m.id}/inbox`} className="font-medium hover:underline">
                            {m.address}
                          </a>
                        </TableCell>
                        <TableCell>{m.display_name}</TableCell>
                        <TableCell className="max-w-64 truncate text-muted-foreground">{m.member_names || t({ id: "admin.admins_only", message: "Admins only" })}</TableCell>
                        <TableCell className="text-right tabular-nums">{m.total}</TableCell>
                        <TableCell>
                          <StatusBadge on={!!m.active} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Button variant="ghost" size="sm" asChild>
                            <a href={`/admin/mailboxes/${m.id}`}>{t({ id: "admin.manage", message: "Manage" })}</a>
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                </div>
              </>
            )}
            <BottomBar className="*:w-full">{newMailbox}</BottomBar>
          </div>
        )}
        {section === "updates" && (
          <div id="updates" className="min-w-0">
            <TabHeading
              title={t({ id: "updates.tab", message: "Updates" })}
              description={t({ id: "updates.tab_sub", message: `This app runs GentleMail ${__APP_VERSION__}. When a newer one is out, admins see it next to the version at the bottom of the sidebar.` })}
            />
            <UpdateCheck on={updateCheck} />
          </div>
        )}
      </div>
    </Shell>
  );
}

/* ---------- Single mailbox ---------- */

/** A mailbox's page in Admin, a tab at a time, each its own address. The open tab loads only what it shows. */
export async function AdminMailboxPage(ri: RequestInfo, tab: AdminMailboxTab) {
  const { params, ctx } = ri;
  const mailbox = await env.DB.prepare("SELECT * FROM mailboxes WHERE id = ?").bind(params.id).first<Mailbox>();
  if (!mailbox) return missing(ri, "mailbox");
  const name = domainOf(mailbox.address);
  const [domain, members] = await Promise.all([
    env.DB.prepare("SELECT id FROM domains WHERE name = ?").bind(name).first<{ id: string }>(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM effective_members mm JOIN users u ON u.id = mm.user_id WHERE mm.mailbox_id = ? AND u.role != 'admin'").bind(mailbox.id).first<{ n: number }>(),
  ]);

  let body: React.ReactNode;
  if (tab === "signature") {
    body = <MailboxSignatureView id={mailbox.id} look={signatureLook(mailbox, logoUrl(mailbox))} />;
  } else if (tab === "access") {
    const { results: users } = await env.DB.prepare(
      `SELECT u.id, u.name, u.email, CASE WHEN u.managed_domain_id IS NOT NULL THEN 'admin' ELSE u.role END AS role,
         EXISTS(SELECT 1 FROM mailbox_members mm WHERE mm.user_id = u.id AND mm.mailbox_id = ?) AS member
       FROM users u WHERE u.managed_domain_id IS NULL OR u.managed_domain_id = (
           SELECT id FROM domains WHERE name = ?) ORDER BY u.name`,
    )
      .bind(mailbox.id, name)
      .all<MailboxUser>();
    body = <MailboxAccessView id={mailbox.id} users={users} />;
  } else {
    body = (
      <MailboxDetailsView
        id={mailbox.id}
        address={mailbox.address}
        name={mailbox.display_name}
        active={!!mailbox.active}
      />
    );
  }

  return (
    <Shell user={ctx.user!} folder="admin">
      <PageHeader title={mailbox.display_name} back={{ href: "/admin/mailboxes", label: t({ id: "admin.mailboxes", message: "Mailboxes" }) }} sub={mailbox.address}>
        {domain && (
          <Button variant="outline" asChild>
            <a href={`/admin/domains/${domain.id}`}>{name}</a>
          </Button>
        )}
        <Button variant="outline" asChild>
          <a href={`/mb/${mailbox.id}/inbox`}>{t({ id: "admin.open_inbox", message: "Open inbox" })}</a>
        </Button>
      </PageHeader>
      <AdminMailboxTabs id={mailbox.id} tab={tab} members={members!.n} />
      <div className="max-w-3xl">{body}</div>
    </Shell>
  );
}
