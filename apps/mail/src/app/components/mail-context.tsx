"use client";

import { createContext, use, useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { navigate } from "rwsdk/client";
import { toast } from "sonner";
import { type MailAction, updateMessages } from "@/app/actions/mail";
import { t } from "@lingui/core/macro";

/*
 * What the list and the open email share. MailLayout (pages/mail-layout.tsx) puts it around both, and
 * it stays mounted from one email to the next: the selection, the scroll and the rows don't start over.
 */

export type ListItem = {
  /** Thread id, or message id in search results. */
  key: string;
  threadId: string;
  folder: string;
  who: string;
  /** The letters in their circle. */
  initials: string;
  subject: string;
  snippet: string;
  date: string;
  unread: boolean;
  starred: boolean;
  attachments: boolean;
  count: number;
  /** A reply to a campaign: "Reply to December newsletter". */
  campaign?: string | null;
};

export type MailListProps = {
  mailboxId: string;
  folder: string;
  /** One row per conversation, or per message (search results). */
  scope: "thread" | "message";
  items: ListItem[];
  showFolder?: boolean;
  /** The conversation in the address, if one is open. */
  openId?: string | null;
  /** What was searched, and the list's page: kept in an email's address, so the same list is next to it. */
  q?: string;
  page?: number;
};

/** From this width the list stays next to the open email (Tailwind's xl, as in MailPanes). */
const SIDE_BY_SIDE = "(min-width: 80rem)";

const LEAVES: MailAction[] = ["archive", "trash", "spam", "inbox", "delete"];

/** What the list will look like once the server has done it: shown at once, undone by React if it fails. */
function after(items: ListItem[], { action, keys, scope }: { action: MailAction; keys: string[]; scope: MailListProps["scope"] }): ListItem[] {
  const on = new Set(keys);
  const set = (change: Partial<ListItem>) => items.map((i) => (on.has(i.key) ? { ...i, ...change } : i));
  if (action === "read" || action === "unread") return set({ unread: action === "unread" });
  if (action === "star" || action === "unstar") return set({ starred: action === "star" });
  // Moved out of the folder. Search results stay where they are, except the ones that no longer show up in a search.
  if (scope === "message" && action !== "trash" && action !== "delete") return items;
  return items.filter((i) => !on.has(i.key));
}

function useMailState({ mailboxId, folder, scope, items: saved, showFolder = false, openId = null, q = "", page = 1 }: MailListProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [, start] = useTransition();
  const [expected, expect] = useOptimistic(saved, after);

  // Where a click is taking us, until the page has followed: the row and the pane change at once.
  const [going, setGoing] = useState<{ from: string | null; to: string | null } | null>(null);
  useEffect(() => setGoing(null), [openId]);
  const activeId = going && going.from === openId ? going.to : openId;
  const goTo = (to: string | null) => setGoing(to === openId ? null : { from: openId, to });

  // The list re-renders from the server after each action: drop selections that are gone.
  useEffect(() => {
    const present = new Set(saved.map((i) => i.key));
    setSelected((s) => {
      const kept = new Set([...s].filter((k) => present.has(k)));
      return kept.size === s.size ? s : kept; // unchanged: keep the same Set, no extra render
    });
  }, [saved]);

  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (page > 1) params.set("page", String(page));
  const list = params.size ? `&${params}` : "";
  const listHref = `/mb/${mailboxId}/${folder}${params.size ? `?${params}` : ""}`;
  const hrefOf = (i: Pick<ListItem, "threadId" | "folder">) => `/mb/${mailboxId}/thread/${i.threadId}?f=${i.folder}${list}`;

  // The open email counts as read: the server marks it so once it's on screen.
  const items = useMemo(() => expected.map((i) => (i.unread && i.threadId === activeId ? { ...i, unread: false } : i)), [expected, activeId]);

  const fromList = useRef(false);
  useEffect(() => {
    if (!openId) fromList.current = false;
  }, [openId]);

  /** A row was clicked: rwsdk follows the link, this shows it right away. */
  const opening = (i: ListItem) => {
    if (!openId) fromList.current = true;
    goTo(i.threadId);
  };

  /** Back to the list alone. On a phone, as the Back button would, so it's where it was. */
  const close = () => {
    goTo(null);
    if (fromList.current && matchMedia("(max-width: 47.999rem)").matches) history.back();
    else void navigate(listHref);
  };

  const perform = (action: MailAction, keys: string[], input: Pick<Parameters<typeof updateMessages>[0], "ids" | "scope" | "folder">, closes: boolean) => {
    // The open email is going: the next one takes its place beside the list, or the list comes back.
    let then: string | null = null;
    if (closes) {
      const at = items.findIndex((i) => i.threadId === activeId);
      const stays = (i: ListItem) => !keys.includes(i.key) && i.threadId !== activeId;
      const next = action !== "unread" && at >= 0 && matchMedia(SIDE_BY_SIDE).matches ? (items.slice(at).find(stays) ?? items.slice(0, at).findLast(stays)) : undefined;
      then = next ? hrefOf(next) : listHref;
      goTo(next?.threadId ?? null);
    }
    // Only what was acted on leaves the selection; on a failure the rows come back, unselected.
    setSelected((s) => new Set([...s].filter((k) => !keys.includes(k))));
    start(async () => {
      expect({ action, keys, scope });
      try {
        const r = await updateMessages({ mailboxId, action, ...input });
        if (r && !r.ok) {
          setGoing(null);
          return void toast.error(r.error);
        }
        if (r?.message) toast.success(r.message);
        if (then) await navigate(then, { history: "replace" });
      } catch {
        setGoing(null);
        toast.error(t({ id: "common.failed_connection", message: "That didn't work. Check your connection and try again." }));
      }
    });
  };

  /** Acts on rows of the list. */
  const run = (action: MailAction, keys: string[]) =>
    perform(
      action,
      keys,
      { ids: keys, scope, folder: scope === "thread" ? folder : undefined },
      scope === "thread" && LEAVES.includes(action) && items.some((i) => i.threadId === activeId && keys.includes(i.key)),
    );

  /** Acts on the open email, from its own bar. `from` is the folder it was opened from. */
  const runOnOpen = (action: MailAction, from: string) => {
    if (!openId) return;
    // The server acts on the thread's messages in `from` only: in search results, its rows in other folders stay.
    const keys = items.filter((i) => i.threadId === openId && (scope === "thread" || i.folder === from)).map((i) => i.key);
    perform(action, keys, { ids: [openId], scope: "thread", folder: from }, LEAVES.includes(action) || action === "unread");
  };

  const toggle = (key: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (!n.delete(key)) n.add(key);
      return n;
    });

  return {
    mailboxId,
    folder,
    showFolder,
    items,
    selected,
    setSelected,
    toggle,
    run,
    runOnOpen,
    hrefOf,
    opening,
    close,
    /** The email open, or opening. */
    activeId,
    /** It isn't here yet: its subject shows from the list. */
    loading: activeId !== null && activeId !== openId,
  };
}

const MailContext = createContext<ReturnType<typeof useMailState> | null>(null);

export function MailProvider({ children, ...props }: MailListProps & { children: React.ReactNode }) {
  return <MailContext value={useMailState(props)}>{children}</MailContext>;
}

export function useMail() {
  const mail = use(MailContext);
  if (!mail) throw new Error("useMail needs a MailProvider around it");
  return mail;
}
