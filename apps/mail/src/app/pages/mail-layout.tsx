import { env } from "cloudflare:workers";
import type { LayoutProps } from "rwsdk/router";
import { Search } from "lucide-react";
import { EmptyState } from "@/app/components/empty-state";
import { FolderArt } from "@/app/components/folder-art";
import { type ListItem, MailProvider } from "@/app/components/mail-context";
import { MailPanes } from "@/app/components/mail-panes";
import { MessageList } from "@/app/components/message-list";
import { Shell } from "@/app/components/shell";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { type Folder, type MessageRow, folderName, getMailboxForUser, isFolder, parseAddrs, searchSql } from "@/lib/db";
import { SPAM_RETENTION_DAYS } from "@/lib/spam";
import { formatDate, initials } from "@/lib/util";
import { plural, t } from "@lingui/core/macro";

const PAGE_SIZE = 50;

type ListRow = MessageRow & { thread_count: number; thread_unread: number; thread_starred: number; campaign_name: string | null };

/** The campaign a message answers, by name: a column of the list's queries. */
const CAMPAIGN_NAME = "(SELECT c.name FROM campaigns c WHERE c.id = m.campaign_id) AS campaign_name";

/** A folder's page of conversations or, with `q`, of messages found. One more than a page, to know if there's another. */
async function listRows(mailbox: { id: string }, folder: Folder, q: string, page: number): Promise<ListRow[]> {
  const offset = (page - 1) * PAGE_SIZE;
  let rows: ListRow[];
  if (q) {
    const search = searchSql(q);
    rows = (
      await env.DB.prepare(
        `SELECT m.*, 1 AS thread_count, (1 - m.is_read) AS thread_unread, m.is_starred AS thread_starred, ${CAMPAIGN_NAME} FROM messages m
         WHERE m.mailbox_id = ? AND m.folder != 'trash'
           AND ${search.sql}
         ORDER BY m.date DESC LIMIT ? OFFSET ?`,
      )
        .bind(mailbox.id, ...search.binds, PAGE_SIZE + 1, offset)
        .all<ListRow>()
    ).results;
  } else {
    // One row per conversation: the latest message of each thread in this folder.
    rows = (
      await env.DB.prepare(
        `SELECT m.*, s.thread_count, s.thread_unread, s.thread_starred, ${CAMPAIGN_NAME} FROM messages m
         JOIN (
           SELECT thread_id, MAX(date) AS last, COUNT(*) AS thread_count, SUM(1 - is_read) AS thread_unread,
             MAX(is_starred) AS thread_starred
           FROM messages WHERE mailbox_id = ?1 AND folder = ?2 GROUP BY thread_id
         ) s ON s.thread_id = m.thread_id AND s.last = m.date
         WHERE m.mailbox_id = ?1 AND m.folder = ?2
         GROUP BY m.thread_id
         ORDER BY m.date DESC LIMIT ?3 OFFSET ?4`,
      )
        .bind(mailbox.id, folder, PAGE_SIZE + 1, offset)
        .all<ListRow>()
    ).results;
  }
  return rows;
}

/** What an empty folder is for. */
function emptyHint(folder: Folder, address: string) {
  switch (folder) {
    case "inbox":
      return t({ id: "mailbox.empty_inbox_hint", message: `New mail to ${address} shows up here.` });
    case "sent":
      return t({ id: "mailbox.empty_sent_hint", message: `What you send from ${address} shows up here.` });
    case "archive":
      return t({ id: "mailbox.empty_archive_hint", message: "Archive a conversation to clear it from the inbox without deleting it." });
    case "spam":
      return t({ id: "mailbox.empty_spam_hint", message: "Suspicious mail lands here instead of in your inbox." });
    case "trash":
      return t({ id: "mailbox.empty_trash_hint", message: "Conversations you delete come here first, so you can still get them back." });
  }
}

/**
 * Around a folder (/mb/:id/:folder) and an open email (/mb/:id/thread/:threadId): the app's frame, the
 * list, and beside it the email, which is the route's own page. Both routes draw the same tree, so going
 * from one email to the next only changes that part. An email's address says which list it was opened
 * from: ?f= its folder, ?q= a search, ?page=. The routes' guards have checked the mailbox before this runs.
 */
export async function MailLayout({ children, requestInfo }: LayoutProps) {
  const { params, ctx, request } = requestInfo!;
  const user = ctx.user!;
  const mailbox = await getMailboxForUser(user, params.mailboxId);
  if (!mailbox) return null;

  const url = new URL(request.url);
  const openId = params.threadId ?? null;
  const q = (url.searchParams.get("q") ?? "").trim();
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  // Searching covers every folder, and its address is the inbox's.
  const asked = openId ? (q ? "inbox" : (url.searchParams.get("f") ?? "")) : params.folder;
  const folder: Folder = isFolder(asked) ? asked : "inbox";

  const found = await listRows(mailbox, folder, q, page);
  const hasMore = found.length > PAGE_SIZE;
  const rows = found.slice(0, PAGE_SIZE);
  const label = folderName(folder);
  const unreadHere = rows.filter((r) => r.thread_unread > 0).length;
  const pageHref = (p: number) => `/mb/${mailbox.id}/${folder}?${new URLSearchParams({ ...(q && { q }), page: String(p) })}`;

  const items: ListItem[] = rows.map((m) => ({
    key: q ? m.id : m.thread_id,
    threadId: m.thread_id,
    folder: q ? m.folder : folder,
    who:
      m.direction === "out"
        ? t({ id: "list.to", message: `To ${parseAddrs(m.to_json).map((a) => a.name || a.address).join(", ") || t({ id: "list.nobody", message: "nobody" })}` })
        : m.from_name || m.from_addr,
    initials: initials(m.direction === "out" ? (parseAddrs(m.to_json)[0]?.name || parseAddrs(m.to_json)[0]?.address || "") : m.from_name || m.from_addr),
    subject: m.subject,
    snippet: m.snippet,
    date: formatDate(m.date),
    unread: m.thread_unread > 0,
    starred: m.thread_starred > 0,
    attachments: !!m.has_attachments,
    count: m.thread_count,
    campaign: m.campaign_name,
  }));

  return (
    <Shell user={user} mailboxId={mailbox.id} folder={q ? undefined : folder} bleed fab={!openId}>
      {/* Another list starts over; another email in the same list doesn't. */}
      <MailProvider
        key={`${mailbox.id} ${folder} ${q} ${page}`}
        mailboxId={mailbox.id}
        folder={folder}
        scope={q ? "message" : "thread"}
        items={items}
        showFolder={!!q}
        openId={openId}
        q={q}
        page={page}
      >
        <MailPanes
          top={
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 pt-3 pb-3 md:px-1.5 md:pt-4 md:pb-4">
        <div className="min-w-0">
          <h1 className="text-2xl leading-tight font-bold tracking-[-0.025em]">{q ? t({ id: "mailbox.search_title", message: "Search" }) : label}</h1>
          <p className="text-[13px] text-muted-foreground">
            {q
              ? t({ id: "mailbox.search_results", message: `Results for “${q}” in ${mailbox.address}` })
              : rows.length === 0
                ? mailbox.address
                : hasMore
                  ? unreadHere
                    ? t({ id: "mailbox.count_more_unread", message: plural(rows.length, { one: `#+ conversation, ${unreadHere} unread`, other: `#+ conversations, ${unreadHere} unread` }) })
                    : t({ id: "mailbox.count_more", message: plural(rows.length, { one: "#+ conversation", other: "#+ conversations" }) })
                  : unreadHere
                    ? t({ id: "mailbox.count_unread", message: plural(rows.length, { one: `# conversation, ${unreadHere} unread`, other: `# conversations, ${unreadHere} unread` }) })
                    : t({ id: "mailbox.count", message: plural(rows.length, { one: "# conversation", other: "# conversations" }) })}
          </p>
        </div>
        <form method="get" action={`/mb/${mailbox.id}/inbox`} role="search" className="relative w-full @2xl:w-96">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input name="q" type="search" placeholder={t({ id: "mailbox.search_placeholder", message: "Search this mailbox" })} defaultValue={q} aria-label={t({ id: "mailbox.search_label", message: "Search mail" })} className="h-10 border-transparent bg-card pl-9 shadow-[0_1px_2px_light-dark(#080b1012,#00000000)] dark:bg-card" />
        </form>
            </div>
          }
          list={
            <>
      {folder === "spam" && !q && (
        <p className="mx-1.5 mb-2 rounded-xl bg-foreground/5 px-4 py-2.5 text-[13px] text-muted-foreground">
          {t({
            id: "mailbox.spam_note",
            message: `Spam is deleted automatically after ${SPAM_RETENTION_DAYS} days. Marking a conversation “Not spam” keeps that sender in your inbox from now on.`,
          })}
        </p>
      )}

      {items.length === 0 ? (
        <EmptyState
          page
          art={<FolderArt scene={q ? "search" : folder} />}
          title={q ? t({ id: "mailbox.nothing_found", message: "Nothing found" }) : t({ id: "mailbox.empty", message: `${label} is empty` })}
          hint={q ? t({ id: "mailbox.nothing_found_hint", message: "Try a name, an address or a word from the subject." }) : emptyHint(folder, mailbox.address)}
        />
      ) : (
        <MessageList />
      )}

      {(page > 1 || hasMore) && (
        <div className="flex justify-end gap-2 px-4 py-4 md:px-6">
          {page > 1 && (
            <Button variant="outline" size="sm" asChild>
              <a href={pageHref(page - 1)}>{t({ id: "mailbox.newer", message: "Newer" })}</a>
            </Button>
          )}
          {hasMore && (
            <Button variant="outline" size="sm" asChild>
              <a href={pageHref(page + 1)}>{t({ id: "mailbox.older", message: "Older" })}</a>
            </Button>
          )}
        </div>
      )}
            </>
          }
        >
          {children}
        </MailPanes>
      </MailProvider>
    </Shell>
  );
}

/** A folder with nothing open: the layout draws the list, and there's nothing beside it. */
export const FolderPage = () => <></>;
