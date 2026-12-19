"use client";

import { Archive, Check, Inbox, ListChecks, Mail, MailOpen, OctagonAlert, Paperclip, ShieldCheck, Star, Trash2, X } from "lucide-react";
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "motion/react";
import { useMail } from "@/app/components/mail-context";
import { StarToggle } from "@/app/components/ui/star-toggle";
import { RowCard } from "@/app/components/ui/row-card";
import { IconButton } from "@/app/components/ui/icon-button";
import { Initials } from "@/app/components/ui/initials";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/app/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { plural, t } from "@lingui/core/macro";
import { folderName } from "@/lib/folders";

/** Which moves make sense from a folder. */
export function movesFor(folder: string) {
  return {
    archive: folder !== "archive" && folder !== "sent" && folder !== "trash" && folder !== "spam",
    inbox: folder === "archive" || folder === "trash",
    notSpam: folder === "spam",
    spam: folder === "inbox" || folder === "archive",
    forever: folder === "trash" || folder === "spam",
  };
}

const EASE = [0.22, 1, 0.36, 1] as const;

/** The rows of the folder or search, from the MailProvider around them. They adapt to the width of their pane, not the window's. */
export function MessageList() {
  const { folder, showFolder, items, selected, setSelected, toggle, run, hrefOf, opening, activeId } = useMail();
  const still = useReducedMotion();

  const keys = [...selected];
  const all = selected.size === items.length;
  const anyUnread = items.some((i) => i.unread && selected.has(i.key));
  const m = movesFor(folder);

  return (
    <TooltipProvider delayDuration={400}>
    <MotionConfig reducedMotion="user">
    <div
      className={cn("flex min-h-0 flex-1 flex-col", selected.size > 0 && "pb-20")}
      onKeyDown={(e) => {
        if (e.key === "Escape" && selected.size) setSelected(new Set());
      }}
    >
      {/* Only there once something is selected: rises from the bottom, over New message on a phone. */}
      <AnimatePresence>
        {selected.size > 0 && (
          <div key="bar" className="@container pointer-events-none fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-35 md:absolute md:bottom-4">
            <motion.div
              role="toolbar"
              aria-label={t({ id: "list.selection", message: "Selected conversations" })}
              initial={{ opacity: 0, y: 28, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.97, transition: { duration: 0.14 } }}
              transition={{ type: "spring", bounce: 0.18, duration: 0.38 }}
              className="pointer-events-auto mx-auto flex h-14 w-full items-center gap-0.5 rounded-2xl bg-foreground px-2 text-background shadow-[0_16px_40px_#080b1047] @2xl:w-fit"
            >
              <BarButton icon={X} label={t({ id: "list.clear", message: "Clear selection" })} iconOnly onClick={() => setSelected(new Set())} />
              <span className="px-1.5 text-[13px] font-semibold whitespace-nowrap tabular-nums" aria-live="polite">
                <span className="@max-2xl:sr-only">{t({ id: "list.selected", message: plural(selected.size, { one: "# selected", other: "# selected" }) })}</span>
                <span className="@2xl:hidden" aria-hidden="true">{selected.size}</span>
              </span>
              {!all && <BarButton icon={ListChecks} label={t({ id: "list.select_all", message: "Select all" })} onClick={() => setSelected(new Set(items.map((i) => i.key)))} />}
              <span className="flex-1 @2xl:w-4" />
              {m.archive && <BarButton icon={Archive} label={t({ id: "action.archive", message: "Archive" })} onClick={() => run("archive", keys)} />}
              {m.inbox && <BarButton icon={Inbox} label={t({ id: "action.to_inbox", message: "Move to inbox" })} onClick={() => run("inbox", keys)} />}
              {m.notSpam && <BarButton icon={ShieldCheck} label={t({ id: "action.not_spam", message: "Not spam" })} onClick={() => run("inbox", keys)} />}
              {anyUnread ? (
                <BarButton icon={MailOpen} label={t({ id: "action.mark_read", message: "Mark read" })} onClick={() => run("read", keys)} />
              ) : (
                <BarButton icon={Mail} label={t({ id: "action.mark_unread", message: "Mark unread" })} onClick={() => run("unread", keys)} />
              )}
              {m.spam && <BarButton icon={OctagonAlert} label={t({ id: "action.spam", message: "Spam" })} onClick={() => run("spam", keys)} />}
              {m.forever ? (
                <BarButton icon={Trash2} label={t({ id: "action.delete_forever", message: "Delete forever" })} danger onClick={() => run("delete", keys)} />
              ) : (
                <BarButton icon={Trash2} label={t({ id: "action.trash", message: "Trash" })} danger onClick={() => run("trash", keys)} />
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ul className="@container px-1 pb-2 md:px-0.5">
        {/* A row that leaves slides off and the ones below close up. */}
        <AnimatePresence initial={false}>
          {items.map((i) => {
            const picked = selected.has(i.key);
            const active = i.threadId === activeId;
            return (
              <motion.li
                key={i.key}
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto", x: 0 }}
                exit={{ opacity: 0, height: 0, x: 48 }}
                transition={still ? { duration: 0 } : { duration: 0.26, ease: EASE, opacity: { duration: 0.16 } }}
                data-thread={i.threadId}
                // The gap under a card is inside its row, so it closes with it; the sides leave room for the shadow.
                className="overflow-hidden px-1 pb-1.5"
              >
                <RowCard picked={picked} active={active}>
                  <SelectCircle
                    picked={picked}
                    unread={i.unread}
                    letters={i.initials}
                    label={t({ id: "list.select_one", message: `Select ${i.subject}` })}
                    onClick={() => toggle(i.key)}
                  />
                  <a
                    href={hrefOf(i)}
                    aria-current={active || undefined}
                    onClick={(e) => {
                      if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) opening(i);
                    }}
                    className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-0.5 rounded-md py-3 outline-none focus-visible:ring-2 focus-visible:ring-violet focus-visible:ring-inset @2xl:min-h-14 @2xl:grid-cols-[minmax(140px,208px)_minmax(0,1fr)_auto] @2xl:py-0"
                  >
                    <span className={cn("flex min-w-0 items-baseline gap-1.5 @max-2xl:text-[15px]", i.unread ? "font-bold" : "font-medium")}>
                      <span className="truncate">{i.who}</span>
                      {i.count > 1 && <span className="text-xs font-normal text-muted-foreground tabular-nums">{i.count}</span>}
                    </span>
                    <span className="col-span-2 row-start-2 min-w-0 truncate @2xl:col-span-1 @2xl:row-start-auto">
                      {showFolder && (
                        <span className="mr-2 rounded-sm bg-secondary px-1.5 py-0.5 text-[11px] text-muted-foreground">{folderName(i.folder)}</span>
                      )}
                      {i.campaign && (
                        <span className="mr-2 rounded-sm bg-secondary px-1.5 py-0.5 text-[11px] font-medium text-foreground">
                          {t({ id: "list.campaign_reply", message: `Reply to ${i.campaign}` })}
                        </span>
                      )}
                      <span className={i.unread ? "font-bold" : undefined}>{i.subject || t({ id: "common.no_subject", message: "(no subject)" })}</span>
                      <span className="ml-2 text-muted-foreground">{i.snippet}</span>
                    </span>
                    <span className="flex items-center gap-2 justify-self-end text-xs whitespace-nowrap text-muted-foreground tabular-nums group-hover:invisible pointer-fine:group-focus-within:invisible">
                      {i.attachments && <Paperclip className="size-3.5" aria-label={t({ id: "list.has_attachments", message: "Has attachments" })} />}
                      <time className={cn(i.unread && "font-bold text-foreground")}>{i.date}</time>
                    </span>
                  </a>
                  <StarToggle starred={i.starred} onClick={() => run(i.starred ? "unstar" : "star", [i.key])} className="text-muted-foreground/45 group-hover:text-muted-foreground" />
                  {/* Quick actions replace the date on hover (desktop), on the row's own colour so they cover a long subject. */}
                  <div className="absolute inset-y-0.5 right-12 hidden items-center gap-0.5 bg-(--row) pl-2 transition-colors duration-100 group-hover:flex pointer-fine:group-focus-within:flex">
                    {m.archive && <IconButton size="sm" label={t({ id: "action.archive", message: "Archive" })} onClick={() => run("archive", [i.key])}><Archive /></IconButton>}
                    {m.inbox && <IconButton size="sm" label={t({ id: "action.to_inbox", message: "Move to inbox" })} onClick={() => run("inbox", [i.key])}><Inbox /></IconButton>}
                    {m.notSpam && <IconButton size="sm" label={t({ id: "action.not_spam", message: "Not spam" })} onClick={() => run("inbox", [i.key])}><ShieldCheck /></IconButton>}
                    {i.unread ? (
                      <IconButton size="sm" label={t({ id: "action.mark_read", message: "Mark read" })} onClick={() => run("read", [i.key])}><MailOpen /></IconButton>
                    ) : (
                      <IconButton size="sm" label={t({ id: "action.mark_unread", message: "Mark unread" })} onClick={() => run("unread", [i.key])}><Mail /></IconButton>
                    )}
                    {m.spam && <IconButton size="sm" label={t({ id: "action.spam", message: "Spam" })} onClick={() => run("spam", [i.key])}><OctagonAlert /></IconButton>}
                    {m.forever ? (
                      <IconButton size="sm" danger label={t({ id: "action.delete_forever", message: "Delete forever" })} onClick={() => run("delete", [i.key])}><Trash2 /></IconButton>
                    ) : (
                      <IconButton size="sm" danger label={t({ id: "action.trash", message: "Trash" })} onClick={() => run("trash", [i.key])}><Trash2 /></IconButton>
                    )}
                  </div>
                </RowCard>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
    </div>
    </MotionConfig>
    </TooltipProvider>
  );
}

/**
 * Who wrote, as a circle that also selects the row: lime while the conversation is unread. Under the
 * pointer it shows an empty ring; selected, a check.
 */
function SelectCircle({ picked, unread, letters, label, onClick }: { picked: boolean; unread: boolean; letters: string; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={picked}
      aria-label={label}
      onClick={onClick}
      // The ::after makes the target 44px tall and wide without making the row taller.
      className="group/pick relative size-9 shrink-0 rounded-full outline-none after:absolute after:-inset-1 focus-visible:ring-2 focus-visible:ring-violet focus-visible:ring-offset-2 focus-visible:ring-offset-card pointer-coarse:size-10"
    >
      <Initials
        letters={letters}
        tone={unread ? "unread" : "quiet"}
        className={cn("absolute inset-0 size-full transition-[opacity,background-color,color] duration-150", !picked && "group-hover/pick:opacity-0 group-focus-visible/pick:opacity-0")}
      />
      <span
        className={cn(
          "absolute inset-1.5 rounded-full border-2 border-muted-foreground/60 opacity-0 transition-opacity duration-150",
          !picked && "group-hover/pick:opacity-100 group-focus-visible/pick:opacity-100",
        )}
      />
      <AnimatePresence initial={false}>
        {picked && (
          <motion.span
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.4, opacity: 0, transition: { duration: 0.1 } }}
            transition={{ type: "spring", bounce: 0.35, duration: 0.3 }}
            className="absolute inset-0 grid place-items-center rounded-full bg-foreground text-background"
          >
            <Check className="size-4" strokeWidth={3} />
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
}

type Icon = React.ComponentType<{ className?: string }>;

/**
 * One action on the selected messages, on the bar's inverted colours. Its word shows when the pane is
 * wide enough; otherwise only the icon, named by its tooltip. The red one (Trash, Delete forever) is red everywhere.
 */
function BarButton({ icon: I, label, onClick, danger, iconOnly }: { icon: Icon; label: string; onClick: () => void; danger?: boolean; iconOnly?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <motion.button
          type="button"
          whileTap={{ scale: 0.92 }}
          onClick={onClick}
          aria-label={label}
          className={cn(
            "inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-full text-[13px] font-medium whitespace-nowrap transition-colors hover:bg-background/15 focus-visible:outline-2 focus-visible:outline-violet",
            !iconOnly && "@2xl:rounded-md @2xl:px-3",
            danger && "text-[light-dark(#ff8f85,#b42318)] hover:bg-[light-dark(#ff8f8526,#b423181f)]",
          )}
        >
          <I className="size-4" />
          {!iconOnly && <span className="@max-2xl:hidden">{label}</span>}
        </motion.button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
