import { Archive, FileText, Megaphone, Inbox, Newspaper, OctagonAlert, PenLine, Send, Settings, Shield, SlidersHorizontal, Trash2 } from "lucide-react";
import type { User } from "@/lib/auth";
import type { UpdateNews } from "@/lib/updates";
import { FOLDERS, type Folder, type SwitcherGroup, folderName } from "@/lib/db";
import { plural, t } from "@lingui/core/macro";
import { cn } from "@/lib/utils";
import { LogoMark, Wordmark, appName, hasLogo } from "./brand";
import { ComposeDock, ComposeFab, NewMessageLink } from "./compose-dock";
import { MailboxSwitcher } from "./mailbox-switcher";
import { PushSync } from "./push";
import { SidebarNav } from "./mobile-nav";
import { buttonVariants } from "./ui/button";
import { CountBadge } from "./ui/count-badge";
import { IconButton } from "./ui/icon-button";
import { Toaster } from "./ui/sonner";
import { UpdateNotice } from "./update-notice";
import { UserMenu } from "./user-menu";

/*
 * The app's frame (sidebar and content area) drawn from what it's given. No database:
 * Shell in shell.tsx loads the mailboxes and unread counts, and stories pass made-up ones.
 */

export type ShellViewProps = {
  /** Who is signed in, and the language saved on the account. Admins also see Admin, API & webhooks and the version. */
  user: Pick<User, "name" | "email" | "role" | "language" | "managedDomain"> & { id?: string; campaigns?: boolean };
  /** The mailboxes this person can open, by domain, with their inbox unread counts. */
  groups: SwitcherGroup[];
  /** The mailbox open now, if any: its folders show. */
  mailboxId?: string;
  /** Unread messages per folder of the open mailbox. */
  unread?: Partial<Record<Folder, number>>;
  /** This person's drafts in the open mailbox. */
  drafts?: number;
  /** The selected sidebar item: a folder, "settings", "lists", "campaigns", "campaign-settings", "admin" (also API keys and webhooks), "security" or "notifications". */
  folder?: string;
  flash?: { msg?: string | null; err?: string | null };
  /** A newer GentleMail, for admins. */
  update?: UpdateNews | null;
  /** The page brings its own sheets (Pane), which scroll by themselves: mail lists, and an email beside them. */
  bleed?: boolean;
  /** No sheet: the page's cards lie on the frame itself (Section `raised`). */
  open?: boolean;
  /** On a phone, New message floats at the bottom right (mail lists). Elsewhere it's in the menu. */
  fab?: boolean;
  children: React.ReactNode;
};

const folderIcon = {
  inbox: Inbox,
  sent: Send,
  archive: Archive,
  spam: OctagonAlert,
  trash: Trash2,
} as const;

function NavItem({
  href,
  active,
  icon: Icon,
  children,
  count,
  strong,
  countLabel,
  i,
}: {
  href: string;
  active?: boolean;
  icon?: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
  count?: number;
  /** Inbox count stands out; other folders get a quiet number. */
  strong?: boolean;
  /** What the count is, for screen readers (default: unread messages). */
  countLabel?: string;
  /** Its place in the phone menu's staggered entrance. */
  i?: number;
}) {
  return (
    <a
      href={href}
      aria-current={active ? "page" : undefined}
      style={i === undefined ? undefined : ({ "--i": i } as React.CSSProperties)}
      className={cn(
        i !== undefined && "nav-item",
        "group relative flex h-9 items-center gap-3 rounded-md px-3 text-[13.5px] text-sidebar-foreground/85 transition-colors",
        "focus-visible:outline-2 focus-visible:outline-violet",
        // The open page has the sheet's own colour, as if it were part of it. Lime is kept for what waits for you.
        active ? "bg-card font-semibold text-sidebar-foreground dark:bg-[#1a222b]" : "hover:bg-sidebar-accent hover:text-sidebar-foreground",
      )}
    >
      {Icon && <Icon className={cn("size-4 shrink-0", active ? "text-sidebar-foreground" : "text-sidebar-muted")} />}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <CountBadge count={count} strong={strong} label={countLabel} />
    </a>
  );
}

export function ShellView({ user, groups, mailboxId, unread = {}, drafts = 0, folder, flash, update, bleed, open, fab, children }: ShellViewProps) {
  const all = groups.flatMap((g) => g.mailboxes);
  const current = all.find((m) => m.id === mailboxId) ?? null;
  // Sent mail is never "unread" for you, so it gets no badge.
  const badge = (f: Folder) => (f === "sent" ? undefined : unread[f]);

  return (
    <div className="app-frame min-h-screen bg-frame max-md:flex max-md:flex-col md:grid md:grid-cols-[256px_minmax(0,1fr)]">
      {/* On the frame's colour, beside the sheet the page sits on; on phones a bar pinned to the top. */}
      <aside className="scrollbar-thin sticky top-0 z-30 flex flex-col gap-1 bg-sidebar p-3 text-sidebar-foreground [--wordmark-dot:light-dark(#a3b300,#ebff01)] max-md:py-2 md:h-screen md:overflow-y-auto">
        <SidebarNav
          bar={
            current && (
              <MailboxSwitcher bar current={{ id: current.id, address: current.address, name: current.name }} groups={groups} folder={folder} />
            )
          }
          brand={
            <a href="/" className="flex h-9 items-center gap-2.5 text-[17px] text-sidebar-foreground">
              {/* The GentleMail wordmark carries the name by itself, as on gentlemail.dev; a renamed instance gets its mark and name. */}
              {hasLogo() ? (
                <Wordmark className="h-[21px]" />
              ) : (
                <>
                  <LogoMark />
                  <Wordmark />
                </>
              )}
            </a>
          }
        >
          {all.length > 0 && (
            <div className="nav-item mb-3 flex items-center gap-1" style={{ "--i": 1 } as React.CSSProperties}>
              <MailboxSwitcher
                current={current && { id: current.id, address: current.address, name: current.name }}
                groups={groups}
                folder={folder}
              />
              {current && (
                <IconButton href={`/mb/${current.id}/settings`} current={folder === "settings"} label={t({ id: "shell.mailbox_settings", message: "Mailbox settings" })}>
                  <Settings />
                </IconButton>
              )}
            </div>
          )}
          {current && (
            <>
              <div className="nav-item -mt-1 mb-3 px-1 pt-1 pb-2" style={{ "--i": 2 } as React.CSSProperties}>
                <NewMessageLink mailboxId={current.id} className={buttonVariants({ variant: "raised", className: "h-10 w-full max-md:h-12" })}>
                  <PenLine className="size-4" /> {t({ id: "shell.new_message", message: "New message" })}
                </NewMessageLink>
              </div>
              <nav aria-label={t({ id: "shell.folders", message: "Folders" })} className="flex flex-col gap-0.5">
                {FOLDERS.map((f, n) => [
                  <NavItem
                    key={f.id}
                    href={`/mb/${current.id}/${f.id}`}
                    active={folder === f.id}
                    icon={folderIcon[f.id]}
                    count={badge(f.id)}
                    strong={f.id === "inbox"}
                    i={3 + n}
                  >
                    {folderName(f.id)}
                  </NavItem>,
                  // Drafts come after Sent: they're the writer's own, not a folder of mail.
                  f.id === "sent" && (
                    <NavItem
                      key="drafts"
                      href={`/mb/${current.id}/drafts`}
                      active={folder === "drafts"}
                      icon={FileText}
                      count={drafts}
                      countLabel={t({ id: "shell.drafts_count", message: plural(drafts, { one: "# draft", other: "# drafts" }) })}
                      i={3 + n}
                    >
                      {t({ id: "folder.drafts", message: "Drafts" })}
                    </NavItem>
                  ),
                ])}
              </nav>
            </>
          )}
          {all.length === 0 && <p className="px-3 text-xs text-sidebar-muted">{t({ id: "shell.no_mailboxes", message: "No mailboxes yet." })}</p>}

          <div
            className="nav-item mt-auto flex flex-col gap-1 pt-6"
            style={{ "--i": 4 + FOLDERS.length } as React.CSSProperties}
          >
            {/* Everything about campaigns in one group: Lists and Campaigns for people with the right, Settings for admins.
                Its title and the space around it set it apart, so its Settings reads as the campaigns' and not the app's. */}
            {(user.campaigns || user.role === "admin") && (
              <nav
                aria-labelledby="nav-campaigns"
                data-slot="nav-group"
                className="mb-3 flex flex-col gap-0.5"
              >
                <span id="nav-campaigns" className="px-3 pb-1 text-xs font-medium text-sidebar-muted">
                  {t({ id: "shell.campaigns", message: "Campaigns" })}
                </span>
                <NavItem href="/lists" active={folder === "lists"} icon={Newspaper}>
                  {t({ id: "shell.lists", message: "Lists" })}
                </NavItem>
                <NavItem href="/campaigns" active={folder === "campaigns"} icon={Megaphone}>
                  {t({ id: "shell.campaigns_item", message: "Campaigns" })}
                </NavItem>
                {user.role === "admin" && (
                  <NavItem href="/campaigns/settings" active={folder === "campaign-settings"} icon={SlidersHorizontal}>
                    {t({ id: "shell.campaign_settings", message: "Settings" })}
                  </NavItem>
                )}
              </nav>
            )}
            {/* Admin holds API keys, assistants and webhooks too, as tabs. */}
            {user.role === "admin" && (
              <NavItem href="/admin" active={folder === "admin"} icon={Shield}>
                {t({ id: "shell.admin", message: "Admin" })}
              </NavItem>
            )}
            {user.managedDomain && (
              <NavItem href="/domain" active={folder === "admin"} icon={Shield}>
                {user.managedDomain}
              </NavItem>
            )}
            <UserMenu name={user.name} email={user.email} isAdmin={user.role === "admin"} language={user.language} />
            {user.role === "admin" && (
              <a
                href="https://github.com/Softwaiz/gentlemail/blob/main/CHANGELOG.md"
                target="_blank"
                rel="noreferrer"
                className="px-3 pt-1 text-[11px] text-sidebar-muted tabular-nums hover:text-sidebar-foreground"
              >
                GentleMail {__APP_VERSION__}
              </a>
            )}
            {/* Opens by itself on the pages of the sidebar, never over a message being written. */}
            {user.role === "admin" && update && <UpdateNotice key={update.releases[0].version} news={update} announce={!!folder} />}
          </div>
        </SidebarNav>
      </aside>

      {/* One sheet that grows with its page or, with `bleed`, the room for the page's own panes. */}
      <main
        className={cn(
          "flex min-w-0 flex-1 flex-col max-md:rounded-t-2xl",
          bleed ? "md:h-dvh md:py-2 md:pr-2" : cn("px-4 pt-6 pb-20 md:my-2 md:mr-2 md:px-8 md:pt-7", open ? "md:px-4" : "bg-background md:rounded-2xl"),
        )}
      >
        {(flash?.msg || flash?.err) && (
          <div className={cn(bleed && "px-4 pt-4 md:px-6")}>
            {flash?.msg && (
              <div role="status" className="mb-5 flex items-center gap-2 rounded-md border bg-card px-4 py-2.5 text-sm font-medium">
                <span className="size-2 rounded-full bg-unread" aria-hidden="true" />
                {flash.msg}
              </div>
            )}
            {flash?.err && (
              <div
                role="alert"
                className="mb-5 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm font-medium text-destructive"
              >
                {flash.err}
              </div>
            )}
          </div>
        )}
        {children}
      </main>
      {/* Messages being written stay here, docked at the bottom right, from page to page. */}
      {user.id && <ComposeDock userId={user.id} />}
      {fab && current && <ComposeFab mailboxId={current.id} />}
      {/* The unread count in the tab and on the app icon; new mail refreshes the list. */}
      <PushSync unread={all.reduce((n, m) => n + (m.unread || 0), 0)} appName={appName()} />
      {/* At the top: the bottom of the screen is where messages are written. */}
      <Toaster position="top-center" />
    </div>
  );
}

/** Page title with an optional line under it and actions on the right. */
export function PageHeader({
  title,
  back,
  sub,
  children,
  className,
  actionsClassName,
}: {
  title: React.ReactNode;
  back?: { href: string; label: string };
  sub?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  actionsClassName?: string;
}) {
  return (
    <header className={cn("mb-6 flex flex-wrap items-end justify-between gap-4", className)}>
      <div className="min-w-0">
        {back && (
          <a
            href={back.href}
            className="mb-1.5 inline-flex items-center gap-1 text-[13px] font-medium text-muted-foreground hover:text-foreground"
          >
            <span aria-hidden="true">‹</span> {back.label}
          </a>
        )}
        <h1 className="text-2xl leading-tight font-semibold tracking-[-0.02em]">{title}</h1>
        {sub && <div className="mt-1 text-sm text-muted-foreground">{sub}</div>}
      </div>
      {children && <div className={cn("flex flex-wrap items-center gap-2", actionsClassName)}>{children}</div>}
    </header>
  );
}
