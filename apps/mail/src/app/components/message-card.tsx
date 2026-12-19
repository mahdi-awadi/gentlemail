"use client";

import { ChevronDown, Download, Forward, Info, Paperclip, Reply, ReplyAll } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useId, useOptimistic, useState, useTransition } from "react";
import { toast } from "sonner";
import { updateMessages } from "@/app/actions/mail";
import { MessageDetailsDialog } from "@/app/components/message-details";
import { ReplyLink } from "@/app/components/thread-reply";
import { DropdownMenuItem } from "@/app/components/ui/dropdown-menu";
import { IconButton } from "@/app/components/ui/icon-button";
import { Initials } from "@/app/components/ui/initials";
import { MoreMenu } from "@/app/components/ui/more-menu";
import { StarToggle } from "@/app/components/ui/star-toggle";
import { cn } from "@/lib/utils";
import { t } from "@lingui/core/macro";

export type MessageCardProps = {
  mailboxId: string;
  id: string;
  name: string;
  /** Their address, when the name isn't it already. */
  address?: string;
  letters: string;
  /** Sent from this mailbox. */
  mine: boolean;
  /** "to …, cc …", shown when unfolded. */
  recipients: string;
  /** The first words, shown when folded. */
  snippet: string;
  /** Short for a folded message, in full for an unfolded one. */
  date: string;
  fullDate: string;
  starred: boolean;
  files: boolean;
  /** The original can be downloaded. */
  original: boolean;
  /** Unfolded when the conversation opens. */
  open: boolean;
  /** The only message has nothing to fold for. */
  foldable: boolean;
  /** The message itself, drawn on the server. */
  children: React.ReactNode;
};

/** One message of a conversation, on its own surface. Folded, it's a line; a click on its top unfolds it. */
export function MessageCard(m: MessageCardProps) {
  const [open, setOpen] = useState(m.open);
  const [details, setDetails] = useState(false);
  const still = useReducedMotion();
  const body = useId();
  const [, start] = useTransition();
  const [starred, setStarred] = useOptimistic(m.starred);
  const star = () =>
    start(async () => {
      setStarred(!starred);
      const failed = t({ id: "common.failed_connection", message: "That didn't work. Check your connection and try again." });
      const r = await updateMessages({ mailboxId: m.mailboxId, ids: [m.id], scope: "message", action: starred ? "unstar" : "star" }).catch(() => ({ ok: false as const, error: failed }));
      if (r && !r.ok) toast.error(r.error);
    });

  const who = (
    <>
      <Initials letters={m.letters} tone={m.mine ? "me" : "quiet"} />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="truncate text-[15px] font-semibold">{m.name}</span>
          {open && m.address && <span className="truncate text-[13px] text-muted-foreground max-sm:hidden">{m.address}</span>}
        </span>
        <span className={cn("block text-[13px] text-muted-foreground", open ? "[overflow-wrap:anywhere]" : "truncate")}>{open ? m.recipients : m.snippet}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
        {m.files && !open && <Paperclip className="size-3.5" aria-label={t({ id: "list.has_attachments", message: "Has attachments" })} />}
        <time>
          <span className={cn(open && "sm:hidden")}>{m.date}</span>
          {open && <span className="max-sm:hidden">{m.fullDate}</span>}
        </time>
        {m.foldable && <ChevronDown aria-hidden="true" className={cn("size-4 transition-transform duration-200 motion-reduce:transition-none", open && "rotate-180")} />}
      </span>
    </>
  );
  const top = "flex min-w-0 flex-1 items-center gap-3 rounded-xl py-3 pl-3 text-left md:pl-4";

  return (
    <article
      aria-label={t({ id: "thread.message_from", message: `Message from ${m.name}` })}
      className={cn(
        "rounded-2xl bg-card shadow-[0_1px_2px_light-dark(#080b1012,#00000000)] transition-[background-color,box-shadow] duration-150",
        !open && "hover:bg-row-hover hover:shadow-[0_2px_5px_light-dark(#080b1029,#00000000)]",
      )}
    >
      <div className="flex items-center gap-1 pr-2">
        {m.foldable ? (
          <button type="button" aria-expanded={open} aria-controls={body} onClick={() => setOpen(!open)} className={cn(top, "cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-violet focus-visible:ring-inset")}>
            {who}
          </button>
        ) : (
          <div className={top}>{who}</div>
        )}
        {open && (
          <IconButton label={t({ id: "details.title", message: "Message details" })} onClick={() => setDetails(true)} className="max-sm:hidden">
            <Info />
          </IconButton>
        )}
        <StarToggle starred={starred} onClick={star} />
        <MoreMenu label={t({ id: "thread.more", message: "More" })}>
          <DropdownMenuItem asChild>
            <ReplyLink mailboxId={m.mailboxId} open={{ reply: m.id }}>
              <Reply /> {t({ id: "thread.reply", message: "Reply" })}
            </ReplyLink>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <ReplyLink mailboxId={m.mailboxId} open={{ reply: m.id, all: true }}>
              <ReplyAll /> {t({ id: "thread.reply_all", message: "Reply all" })}
            </ReplyLink>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <ReplyLink mailboxId={m.mailboxId} open={{ forward: m.id }}>
              <Forward /> {t({ id: "thread.forward", message: "Forward" })}
            </ReplyLink>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDetails(true)}>
            <Info /> {t({ id: "details.title", message: "Message details" })}
          </DropdownMenuItem>
          {m.original && (
            <DropdownMenuItem asChild>
              <a href={`/raw/${m.id}`}>
                <Download /> {t({ id: "thread.original", message: "Original .eml" })}
              </a>
            </DropdownMenuItem>
          )}
        </MoreMenu>
      </div>
      <MessageDetailsDialog id={m.id} open={details} onOpenChange={setDetails} />
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={body}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={still ? { duration: 0 } : { duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="px-3 pt-1 pb-5 md:pr-6 md:pl-16">{m.children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}
