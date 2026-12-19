import { CircleAlert, CircleCheck, Pause, Play, Plus } from "lucide-react";
import { pauseCampaignAction, resumeCampaignAction } from "@/app/actions/campaign-sending";
import { createCampaignAction } from "@/app/actions/campaigns";
import { ActionButton, FormDialog } from "@/app/components/action-form";
import { SendBlocked } from "@/app/components/campaign-send-blocked";
import { SendDialog, type SendDialogProps } from "@/app/components/campaign-send-dialog";
import { BottomBar, tableCard } from "@/app/components/bottom-bar";
import { CampaignEditor, type CampaignEditorProps, EDITOR_FORM } from "@/app/components/campaign-editor";
import { CampaignMenu } from "@/app/components/campaign-menu";
import { EmptyState, NoCampaignArt } from "@/app/components/empty-state";
import { Pager } from "@/app/components/pager";
import { Field } from "@/app/components/section";
import { NameInput } from "@/app/components/ui/name-input";
import { PageHeader } from "@/app/components/shell-view";
import { Button } from "@/app/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/components/ui/table";
import type { CampaignStatus, SendProblem } from "@/lib/campaigns";
import { cn } from "@/lib/utils";
import { dateLocale } from "@/lib/util";
import { t } from "@lingui/core/macro";

/*
 * Campaigns, drawn from what they're given (pages/campaigns.tsx loads it; stories pass made-up data).
 */

export type CampaignItem = {
  id: string;
  name: string;
  subject: string;
  status: CampaignStatus;
  lists: string;
  sent: number;
  total: number;
  /** When it last changed, already formatted. */
  date: string;
};

/** A template to start from: GentleMail's own, then the ones people saved. */
export type TemplateOption = { id: string; name: string; description: string };

const num = (n: number) => n.toLocaleString(dateLocale());

/** Called while rendering, so the words are in the reader's language. */
export const statusName = (s: CampaignStatus) =>
  ({
    draft: t({ id: "campaigns.status_draft", message: "Draft" }),
    scheduled: t({ id: "campaigns.status_scheduled", message: "Scheduled" }),
    sending: t({ id: "campaigns.status_sending", message: "Sending" }),
    paused: t({ id: "campaigns.status_paused", message: "Paused" }),
    done: t({ id: "campaigns.status_done", message: "Sent" }),
    cancelled: t({ id: "campaigns.status_cancelled", message: "Cancelled" }),
  })[s];

export function CampaignStatusPill({ status }: { status: CampaignStatus }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        status === "draft" && "bg-muted text-muted-foreground",
        (status === "scheduled" || status === "paused") && "bg-violet/15 text-foreground",
        status === "sending" && "bg-lime/25 text-foreground dark:bg-lime/15 dark:text-lime",
        status === "done" && "bg-lime/25 text-foreground dark:bg-lime/15 dark:text-lime",
        status === "cancelled" && "bg-destructive/10 text-destructive",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-full",
          status === "draft" && "bg-muted-foreground/50",
          (status === "scheduled" || status === "paused") && "bg-violet",
          status === "sending" && "bg-unread motion-safe:animate-pulse",
          status === "done" && "bg-unread",
          status === "cancelled" && "bg-destructive",
        )}
      />
      {statusName(status)}
    </span>
  );
}

function NewCampaignDialog({ templates, big }: { templates: TemplateOption[]; big?: boolean }) {
  return (
    <FormDialog
      trigger={
        <Button size={big ? "default" : undefined} className="max-md:w-full">
          <Plus /> {t({ id: "campaigns.new", message: "New campaign" })}
        </Button>
      }
      title={t({ id: "campaigns.new", message: "New campaign" })}
      description={t({ id: "campaigns.new_hint", message: "Name it, and choose what to start from. You'll write it next." })}
      action={createCampaignAction}
      submitLabel={t({ id: "campaigns.create", message: "Create and write" })}
      wide
    >
      <Field label={t({ id: "campaigns.name", message: "Name" })} hint={t({ id: "campaigns.name_hint", message: "For your team only: subscribers never see it." })}>
        <NameInput name="name" required autoFocus maxLength={120} placeholder={t({ id: "campaigns.name_placeholder", message: "December newsletter" })} />
      </Field>
      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-sm font-medium">{t({ id: "campaigns.start_from", message: "Start from" })}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {[{ id: "blank", name: t({ id: "campaigns.template_blank", message: "Blank" }), description: t({ id: "campaigns.template_blank_hint", message: "An empty page." }) }, ...templates].map((tpl, i) => (
            <label
              key={tpl.id}
              className="flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm transition-colors hover:bg-accent/40 has-[:checked]:border-foreground/40 has-[:checked]:bg-accent/50"
            >
              <input type="radio" name="template" value={tpl.id} defaultChecked={i === 0} className="mt-1 accent-[var(--color-foreground)]" />
              <span className="grid gap-0.5">
                <span className="font-medium">{tpl.name}</span>
                <span className="text-xs text-muted-foreground">{tpl.description}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </FormDialog>
  );
}

export type CampaignsViewProps = { campaigns: CampaignItem[]; templates: TemplateOption[]; page: number; pages: number };

/** Every campaign, latest changed first. */
export function CampaignsView({ campaigns, templates, page, pages }: CampaignsViewProps) {
  return (
    <>
      <PageHeader
        title={t({ id: "campaigns.title", message: "Campaigns" })}
        sub={t({ id: "campaigns.sub", message: "Emails written once and sent to your lists, a few at a time. Replies come back to a mailbox you choose." })}
        actionsClassName="max-md:hidden"
      >
        {campaigns.length > 0 && <NewCampaignDialog templates={templates} />}
      </PageHeader>
      {campaigns.length === 0 ? (
        <div className="grid place-items-center rounded-lg border border-dashed">
          <EmptyState
            art={<NoCampaignArt />}
            title={t({ id: "campaigns.empty", message: "No campaigns yet." })}
            hint={t({ id: "campaigns.empty_hint", message: "Write one with New campaign, from a blank page or a ready template, then send it to one or more lists." })}
          />
          <div className="pb-12 max-md:hidden">
            <NewCampaignDialog templates={templates} big />
          </div>
        </div>
      ) : (
        <div id="campaigns" className="scroll-mt-4">
          <div className={tableCard}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t({ id: "campaigns.name", message: "Name" })}</TableHead>
                  <TableHead>{t({ id: "campaigns.status", message: "Status" })}</TableHead>
                  <TableHead>{t({ id: "campaigns.lists", message: "Lists" })}</TableHead>
                  <TableHead className="text-right">{t({ id: "campaigns.sent_column", message: "Sent" })}</TableHead>
                  <TableHead className="text-right">{t({ id: "campaigns.changed", message: "Changed" })}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaigns.map((c) => (
                  <TableRow key={c.id} className="relative">
                    <TableCell className="min-w-56 whitespace-normal">
                      <a href={`/campaigns/${c.id}`} className="font-medium after:absolute after:inset-0 hover:underline focus-visible:outline-2 focus-visible:outline-violet">
                        {c.name}
                      </a>
                      <div className="line-clamp-1 text-xs text-muted-foreground">{c.subject || t({ id: "campaigns.no_subject_yet", message: "(no subject yet)" })}</div>
                    </TableCell>
                    <TableCell>
                      <CampaignStatusPill status={c.status} />
                    </TableCell>
                    <TableCell className="min-w-40 whitespace-normal text-muted-foreground">{c.lists || "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.total ? `${num(c.sent)} / ${num(c.total)}` : "—"}</TableCell>
                    <TableCell className="text-right whitespace-nowrap text-muted-foreground">{c.date}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pager page={page} pages={pages} href={(n) => `/campaigns?page=${n}`} section="campaigns" className="mt-4" />
        </div>
      )}
      <BottomBar className="*:w-full">
        <NewCampaignDialog templates={templates} />
      </BottomBar>
    </>
  );
}

/** What stops a campaign from going, as people read it. */
export const problemText = (p: SendProblem) =>
  ({
    no_lists: t({ id: "campaigns.problem_lists", message: "Choose at least one list." }),
    no_recipients: t({ id: "campaigns.problem_recipients", message: "Nobody on these lists can receive it yet." }),
    no_match: t({ id: "campaigns.problem_match", message: "Nobody matches these conditions." }),
    condition_incomplete: t({ id: "campaigns.problem_condition", message: "Give every condition a value, or remove it." }),
    condition_field_gone: t({ id: "campaigns.problem_condition_gone", message: "Remove the conditions on fields these lists don't have, or choose a list that has them." }),
    no_delivery: t({id:"campaigns.noDelivery",message:"Configure the CAMPAIGN_DELIVERY service binding to send campaigns."}),
    no_sender: t({ id: "campaigns.problem_sender", message: "Choose who it's from: a sender on an active domain." }),
    no_reply: t({ id: "campaigns.problem_reply", message: "Choose the mailbox replies go to." }),
    no_subject: t({ id: "campaigns.problem_subject", message: "Give every language version a subject." }),
    no_content: t({ id: "campaigns.problem_content", message: "Write the message of every language version." }),
    no_postal_address: t({ id: "campaigns.problem_address", message: "An admin adds your postal address in Campaigns → Settings → Sending: every campaign shows it." }),
  })[p];

export type CampaignProgressProps = {
  total: number;
  waiting: number;
  sent: number;
  failed: number;
  skipped: number;
  unknown: number;
  unsubscribed: number;
  replies: number;
  /** People whose email's image loaded at least once; null when the campaign doesn't record opens. */
  opened: number | null;
  languages: { language: string; label: string; sent: number; total: number }[];
  /** Already formatted. */
  nextBatch: string | null;
  expectedEnd: string | null;
  startsAt: string | null;
  pace: { batchSize: number; intervalMinutes: number };
  /** Why it stopped by itself, if it did. */
  stopped: string | null;
  latestReplies: { id: string; href: string; who: string; subject: string; date: string }[];
};

/** Why a campaign stopped by itself, as people read it. */
export const stoppedText = (reason: string) =>
  ({
    not_connected: t({ id: "campaigns.stopped_delivery", message: "Campaign delivery is unavailable. Resume once the service is connected." }),
    no_sender: t({ id: "campaigns.stopped_sender", message: "Its sender is no longer verified. Resume once it is." }),
    no_reply: t({ id: "campaigns.stopped_reply", message: "Its Reply-To mailbox was deleted. Duplicate the campaign to choose another." }),
    no_postal_address: t({ id: "campaigns.stopped_address", message: "The postal address was removed from Campaigns → Settings → Sending. Resume once it's back." }),
    no_content: t({ id: "campaigns.stopped_content", message: "Its default version is missing." }),
    no_link_key: t({ id: "campaigns.stopped_link_key", message: "Unsubscribe links can't be signed: the SETTINGS_KEY secret is missing. Resume once it's set." }),
  })[reason] ?? reason;

function Stat({ label, value, tone, detail }: { label: string; value: number; tone?: "danger" | "muted"; detail?: string }) {
  return (
    <div className="rounded-md border bg-card px-3 py-2.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("text-lg font-semibold tabular-nums", tone === "danger" && value > 0 && "text-destructive", tone === "muted" && "text-muted-foreground")}>
        {num(value)}
        {detail && <span className="ml-1.5 text-sm font-normal text-muted-foreground">{detail}</span>}
      </div>
    </div>
  );
}

/** Where a campaign stands (item 24): sent of how many, what didn't go and why, by language, and when it should end. */
export function CampaignProgress({ p, status }: { p: CampaignProgressProps; status: CampaignStatus }) {
  const done = p.sent + p.failed + p.skipped + p.unknown;
  const pct = p.total ? Math.round((done / p.total) * 100) : 0;
  return (
    <section className="mb-6 rounded-lg border bg-card p-4 sm:p-6" aria-labelledby="campaign-progress">
      <h2 id="campaign-progress" className="sr-only">{t({ id: "campaigns.progress", message: "Progress" })}</h2>
      {p.stopped && status === "paused" && (
        <p role="alert" className="mb-4 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{stoppedText(p.stopped)}</p>
      )}
      <p className="text-2xl font-semibold tracking-[-0.02em] tabular-nums">
        {t({ id: "campaigns.sent_of", message: `${num(p.sent)} of ${num(p.total)} sent` })}
      </p>
      <div
        className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={t({ id: "campaigns.progress", message: "Progress" })}
      >
        <div className="h-full rounded-full bg-lime motion-safe:transition-[width] motion-safe:duration-500" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        {status === "scheduled" && p.startsAt
          ? t({ id: "campaigns.starts_at", message: `Starts ${p.startsAt}.` })
          : status === "sending" && p.nextBatch
            ? t({ id: "campaigns.next_batch", message: `Next batch ${p.nextBatch}, ${p.pace.batchSize} every ${p.pace.intervalMinutes} minutes.` })
            : null}{" "}
        {(status === "sending" || status === "scheduled") && p.expectedEnd && t({ id: "campaigns.expected_end", message: `The last ones around ${p.expectedEnd}.` })}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label={t({ id: "campaigns.stat_waiting", message: "Waiting" })} value={p.waiting} tone="muted" />
        <Stat label={t({ id: "campaigns.stat_failed", message: "Failed" })} value={p.failed} tone="danger" />
        <Stat label={t({ id: "campaigns.stat_skipped", message: "Skipped" })} value={p.skipped} />
        <Stat label={t({ id: "campaigns.stat_unknown", message: "Not sure it went" })} value={p.unknown} />
        <Stat label={t({ id: "campaigns.stat_unsubscribed", message: "Unsubscribed since" })} value={p.unsubscribed} />
        <Stat label={t({ id: "campaigns.stat_replies", message: "Replies" })} value={p.replies} />
        {p.opened !== null && (
          <Stat
            label={t({ id: "campaigns.stat_opened", message: "Opened" })}
            value={p.opened}
            detail={t({ id: "campaigns.opened_rate", message: `${p.sent + p.unknown ? Math.round((p.opened / (p.sent + p.unknown)) * 100) : 0}% of sent` })}
          />
        )}
      </div>
      {p.opened !== null && (
        <p className="mt-2 text-xs text-muted-foreground">
          {t({ id: "campaigns.opened_hint", message: "Opens are approximate. Apple Mail loads images in advance, so some count without being read; Gmail loads them once through its own server; many apps block images, so some people read without being counted." })}
        </p>
      )}
      {p.unknown > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          {t({ id: "campaigns.unknown_hint", message: "Not sure it went: sending was interrupted between handing the email to the delivery service and recording it. They are never sent it again, so nobody gets it twice." })}
        </p>
      )}
      {p.languages.length > 1 && (
        <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {p.languages.map((l) => (
            <span key={l.language} className="tabular-nums">
              <span className="font-medium">{l.label}</span> {t({ id: "campaigns.language_progress", message: `${num(l.sent)} of ${num(l.total)}` })}
            </span>
          ))}
        </p>
      )}
      {p.latestReplies.length > 0 && (
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-medium">{t({ id: "campaigns.latest_replies", message: "Latest replies" })}</h3>
          <ul className="grid gap-1">
            {p.latestReplies.map((r) => (
              <li key={r.id}>
                <a href={r.href} className="flex items-baseline gap-3 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-violet">
                  <span className="shrink-0 font-medium">{r.who}</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">{r.subject}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{r.date}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export type CampaignViewProps = {
  status: CampaignStatus;
  problems: SendProblem[];
  editor: CampaignEditorProps;
  /** For drafts: the Send dialog. */
  send?: Omit<SendDialogProps, "ready">;
  /** Once started. */
  progress?: CampaignProgressProps;
};

/** One campaign: what's left before it can go and the editor, or once started, its progress and its content read-only. */
export function CampaignView({ status, problems, editor, send, progress }: CampaignViewProps) {
  const id = editor.campaign.id;
  const save = (
    <Button type="submit" form={EDITOR_FORM} variant={send ? "outline" : "default"} className="max-md:w-full">
      {t({ id: "campaigns.save", message: "Save" })}
    </Button>
  );
  const main =
    status === "draft" ? (
      send && (problems.length ? <SendBlocked reasons={problems.map((p) => ({ problem: p, text: problemText(p) }))} /> : <SendDialog {...send} ready />)
    ) : status === "sending" || status === "scheduled" ? (
      <ActionButton action={pauseCampaignAction} args={[id]} className="max-md:w-full">
        <Pause /> {t({ id: "campaigns.pause", message: "Pause" })}
      </ActionButton>
    ) : status === "paused" ? (
      <ActionButton action={resumeCampaignAction} args={[id]} className="max-md:w-full">
        <Play /> {t({ id: "campaigns.resume", message: "Resume" })}
      </ActionButton>
    ) : null;
  return (
    <>
      <PageHeader
        back={{ href: "/campaigns", label: t({ id: "campaigns.title", message: "Campaigns" }) }}
        title={
          <span className="inline-flex flex-wrap items-center gap-3">
            {editor.campaign.name}
            <CampaignStatusPill status={status} />
          </span>
        }
      >
        {editor.editable && <span className="max-md:hidden">{save}</span>}
        {main && <span className="max-md:hidden">{main}</span>}
        <CampaignMenu
          id={id}
          name={editor.campaign.name}
          canDelete={status === "draft" || status === "done" || status === "cancelled"}
          canCancel={status === "sending" || status === "scheduled" || status === "paused"}
        />
      </PageHeader>
      {progress && <CampaignProgress p={progress} status={status} />}
      {editor.editable && (
        <div
          role="status"
          className={cn("mb-6 rounded-lg border px-4 py-3 text-sm", problems.length ? "border-violet/30 bg-violet/5" : "border-lime-500/30 bg-lime/10")}
        >
          {problems.length ? (
            <>
              <p className="flex items-center gap-2 font-medium">
                <CircleAlert className="size-4 text-violet" aria-hidden="true" /> {t({ id: "campaigns.before_sending", message: "Before it can be sent" })}
              </p>
              <ul className="mt-1.5 grid gap-1 pl-6 text-muted-foreground">
                {problems.map((p) => (
                  <li key={p} className="list-disc">
                    {problemText(p)}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="flex items-center gap-2 font-medium">
              <CircleCheck className="size-4" aria-hidden="true" /> {t({ id: "campaigns.ready", message: "Ready to send." })}
            </p>
          )}
        </div>
      )}
      <CampaignEditor {...editor} />
      {(editor.editable || main) && (
        <BottomBar className="*:flex-1">
          {editor.editable && save}
          {main}
        </BottomBar>
      )}
    </>
  );
}
