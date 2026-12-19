"use client";

import { Check, CircleAlert, Download, Minus, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { getMessageDetails } from "@/app/actions/queries";
import { CopyButton } from "@/app/components/copy-button";
import { Button } from "@/app/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/app/components/ui/dialog";
import type { Check as AuthCheck, MailHeader } from "@/lib/headers";
import { cn } from "@/lib/utils";
import { t } from "@lingui/core/macro";

export type MessageDetails = {
  from: string;
  /** Where an answer goes, when it isn't the sender. */
  replyTo: string | null;
  to: string;
  cc: string;
  bcc: string;
  date: string;
  subject: string;
  messageId: string | null;
  size: string;
  incoming: boolean;
  /** Null when the server that received it left no result. */
  checks: AuthCheck[] | null;
  /** The original's headers, in order; null when there's no original (mail sent from here). */
  headers: MailHeader[] | null;
  /** The same, as received, to copy. */
  raw: string;
  /** Too long to show whole. */
  cut: boolean;
};

const checkName = { spf: "SPF", dkim: "DKIM", dmarc: "DMARC" };

/** What a result means, in words. */
function meaning({ check, result, domain }: AuthCheck) {
  const who = domain || t({ id: "details.the_domain", message: "the sender's domain" });
  if (check === "spf")
    return result === "pass"
      ? t({ id: "details.spf_pass", message: `Sent from a server ${who} allows.` })
      : result === "fail"
        ? t({ id: "details.spf_fail", message: `Sent from a server ${who} doesn't list. Forwarded mail often fails this.` })
        : t({ id: "details.spf_none", message: "The domain doesn't say which servers may send for it." });
  if (check === "dkim")
    return result === "pass"
      ? t({ id: "details.dkim_pass", message: `Signed by ${who}, and not changed on the way.` })
      : result === "fail"
        ? t({ id: "details.dkim_fail", message: "The signature doesn't match: the message was changed, or isn't from them." })
        : t({ id: "details.dkim_none", message: "The message isn't signed." });
  return result === "pass"
    ? t({ id: "details.dmarc_pass", message: `The address you see in From really is ${who}.` })
    : result === "fail"
      ? t({ id: "details.dmarc_fail", message: "The address you see in From couldn't be confirmed. Be careful with links and requests." })
      : t({ id: "details.dmarc_none", message: "The domain has no rule for checking its From address." });
}

function CheckRow({ c, i }: { c: AuthCheck; i: number }) {
  const Icon = c.result === "pass" ? Check : c.result === "fail" ? X : Minus;
  const word =
    c.result === "pass" ? t({ id: "details.passed", message: "Passed" }) : c.result === "fail" ? t({ id: "details.failed", message: "Failed" }) : t({ id: "details.no_result", message: "Not set up" });
  return (
    <motion.li
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1], delay: i * 0.06 }}
      className="flex gap-3 px-4 py-3"
    >
      <span
        aria-hidden="true"
        className={cn(
          "mt-0.5 grid size-6 shrink-0 place-items-center rounded-full",
          c.result === "pass" ? "bg-foreground text-background" : c.result === "fail" ? "bg-destructive text-white" : "bg-foreground/10 text-muted-foreground",
        )}
      >
        <Icon className="size-3.5" strokeWidth={3} />
      </span>
      <span className="min-w-0 text-sm">
        <span className="font-semibold">{checkName[c.check]}</span> <span className={cn(c.result === "fail" ? "font-medium text-destructive" : "text-muted-foreground")}>{word}</span>
        <span className="block text-[13px] [overflow-wrap:anywhere] text-muted-foreground">{meaning(c)}</span>
      </span>
    </motion.li>
  );
}

/** Everything about a message that isn't its text. Only draws what it's given. */
export function MessageDetailsView({ id, d }: { id: string; d: MessageDetails }) {
  const rows: [string, string | null][] = [
    [t({ id: "details.from", message: "From" }), d.from],
    [t({ id: "details.reply_to", message: "Replies go to" }), d.replyTo],
    [t({ id: "details.to", message: "To" }), d.to],
    [t({ id: "details.cc", message: "Cc" }), d.cc],
    [t({ id: "details.bcc", message: "Bcc" }), d.bcc],
    [t({ id: "details.date", message: "Date" }), d.date],
    [t({ id: "details.subject", message: "Subject" }), d.subject],
    [t({ id: "details.message_id", message: "Message ID" }), d.messageId],
    [t({ id: "details.size", message: "Size" }), d.size],
  ];
  return (
    <div className="grid min-w-0 gap-6">
      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[7rem_minmax(0,1fr)]">
        {rows.map(
          ([name, value]) =>
            value && (
              <div key={name} className="contents">
                <dt className="text-muted-foreground max-sm:-mb-1.5 max-sm:text-[13px]">{name}</dt>
                <dd className={cn("[overflow-wrap:anywhere]", value === d.from && "font-semibold", value === d.messageId && "font-mono text-[13px]")}>{value}</dd>
              </div>
            ),
        )}
      </dl>

      {d.incoming && (
        <section className="min-w-0">
          <h3 className="mb-2 font-semibold">{t({ id: "details.checks", message: "Is it really from them?" })}</h3>
          {d.checks ? (
            <ul className="divide-y divide-foreground/8 rounded-xl bg-field">
              {d.checks.map((c, i) => (
                <CheckRow key={c.check} c={c} i={i} />
              ))}
            </ul>
          ) : (
            <p className="flex items-start gap-2 text-[13px] text-muted-foreground">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {t({ id: "details.no_checks", message: "This message has no check results from the server that received it." })}
            </p>
          )}
        </section>
      )}

      {d.headers ? (
        <section className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <h3 className="font-semibold">{t({ id: "details.headers", message: "All headers" })}</h3>
            <div className="flex flex-wrap gap-2">
              <CopyButton text={d.raw} />
              <Button variant="outline" asChild>
                <a href={`/raw/${id}`}>
                  <Download /> {t({ id: "thread.original", message: "Original .eml" })}
                </a>
              </Button>
            </div>
          </div>
          {/* Focusable, so the keyboard can scroll it. */}
          <div tabIndex={0} role="region" aria-label={t({ id: "details.headers", message: "All headers" })} className="scrollbar-thin max-h-72 overflow-y-auto overscroll-contain rounded-xl bg-field px-4 py-3 font-mono text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-violet">
            {d.headers.map((h, i) => (
              <p key={i} className="mb-1.5 [overflow-wrap:anywhere] last:mb-0">
                <span className="font-semibold">{h.name}:</span> <span className="text-muted-foreground">{h.value}</span>
              </p>
            ))}
          </div>
          {d.cut && <p className="mt-2 text-[13px] text-muted-foreground">{t({ id: "details.cut", message: "These headers are very long. The original has them all." })}</p>}
        </section>
      ) : (
        <p className="text-[13px] text-muted-foreground">
          {d.incoming
            ? t({ id: "details.no_original", message: "The original of this message isn't stored, so its other headers can't be shown." })
            : t({ id: "details.sent_here", message: "Sent from here. The other headers are added by the servers that deliver it." })}
        </p>
      )}
    </div>
  );
}

/** The window itself: reads the details when it opens. */
export function MessageDetailsDialog({ id, open, onOpenChange }: { id: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [details, setDetails] = useState<MessageDetails | "failed" | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setDetails(null);
    getMessageDetails(id)
      .then((d) => live && setDetails(d && "from" in d ? d : "failed"))
      .catch(() => live && setDetails("failed"));
    return () => {
      live = false;
    };
  }, [open, id, tries]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t({ id: "details.title", message: "Message details" })}</DialogTitle>
          <DialogDescription>{t({ id: "details.intro", message: "Where this message comes from, and the information that travelled with it." })}</DialogDescription>
        </DialogHeader>
        {details === "failed" ? (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {t({ id: "details.error", message: "The details couldn't be read." })}
            <Button variant="secondary" size="sm" onClick={() => setTries(tries + 1)}>
              {t({ id: "details.retry", message: "Try again" })}
            </Button>
          </div>
        ) : details ? (
          <MessageDetailsView id={id} d={details} />
        ) : (
          <div aria-busy="true" className="grid gap-3 motion-safe:animate-pulse">
            {[60, 45, 52, 70, 38].map((w) => (
              <div key={w} className="h-4 rounded bg-muted" style={{ width: `${w}%` }} />
            ))}
            <div className="mt-3 h-36 rounded-xl bg-muted" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
