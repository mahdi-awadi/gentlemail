import { ListMenu } from "@/app/components/list-menu";
import { CopyButton } from "@/app/components/copy-button";
import { ExternalLink, Plus, Search, Trash2, TriangleAlert, Users } from "lucide-react";
import {
  addFieldAction,
  addSubscriberAction,
  createListAction,
  deleteListAction,
  eraseSubscriberAction,
  removeFieldAction,
  unsubscribeAction,
  updateSubscriberAction,
} from "@/app/actions/lists";
import { ActionButton, ConfirmAction, FormDialog } from "@/app/components/action-form";
import { FirstTime } from "@/app/components/first-time";
import { FormSelect } from "@/app/components/form-select";
import { Field, Section } from "@/app/components/section";
import { Pager } from "@/app/components/pager";
import { SectionLink } from "@/app/components/section-link";
import { PageHeader } from "@/app/components/shell-view";
import { Button } from "@/app/components/ui/button";
import { Checkbox } from "@/app/components/ui/checkbox";
import { Input } from "@/app/components/ui/input";
import { NameInput } from "@/app/components/ui/name-input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/components/ui/table";
import { Textarea } from "@/app/components/ui/textarea";
import type { SendingProblem } from "@/lib/list-pages";
import type { Counts, FieldType, ListField, MemberSource, MemberStatus } from "@/lib/lists";
import { cn } from "@/lib/utils";
import { dateLocale } from "@/lib/util";
import { plural, t } from "@lingui/core/macro";

/*
 * Lists and their subscribers, drawn from what they're given (pages/lists.tsx loads it; stories pass made-up data).
 */

export type ListSummary = { id: string; name: string; description: string; counts: Counts };

export type MemberItem = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  /** A locale such as "fr", or null. */
  language: string | null;
  fields: Record<string, string | number>;
  status: MemberStatus;
  source: MemberSource;
  /** When they joined (or asked to), already formatted. */
  date: string;
};

export type LanguageOption = { value: string; label: string };

/** Called while rendering, so the words are in the reader's language. */
export const statusName = (s: MemberStatus) =>
  ({
    subscribed: t({ id: "lists.status_subscribed", message: "Subscribed" }),
    pending: t({ id: "lists.status_pending", message: "Waiting for confirmation" }),
    unsubscribed: t({ id: "lists.status_unsubscribed", message: "Unsubscribed" }),
    bounced: t({ id: "lists.status_bounced", message: "Bounced" }),
  })[s];

const sourceName = (s: MemberSource) =>
  ({
    page: t({ id: "lists.source_page", message: "Subscribe page" }),
    api: t({ id: "lists.source_api", message: "API" }),
    import: t({ id: "lists.source_import", message: "Import" }),
    manual: t({ id: "lists.source_manual", message: "Added by hand" }),
  })[s];

const typeName = (k: FieldType) =>
  ({
    text: t({ id: "lists.type_text", message: "Text" }),
    number: t({ id: "lists.type_number", message: "Number" }),
    date: t({ id: "lists.type_date", message: "Date" }),
  })[k];

/** 1240 → "1,240" (or "1 240" in French). */
const num = (n: number) => n.toLocaleString(dateLocale());

/** How a variable is written in a campaign: {{company}}. Kept out of messages, where braces mean something. */
const variable = (key: string) => `{{${key}}}`;

/** Anyone in the list, whatever their status: what a search or a filter counts. */
const peopleCount = (n: number) => t({ id: "lists.count_people", message: plural(n, { one: "# person", other: "# people" }) });
const subscribedCount = (n: number) => t({ id: "lists.count_subscribed", message: plural(n, { one: "# subscriber", other: "# subscribers" }) });

function StatusPill({ status }: { status: MemberStatus }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        status === "subscribed" && "bg-lime/25 text-foreground dark:bg-lime/15 dark:text-lime",
        status === "pending" && "bg-violet/15 text-foreground",
        status === "unsubscribed" && "bg-muted text-muted-foreground",
        status === "bounced" && "bg-destructive/10 text-destructive",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-full",
          status === "subscribed" && "bg-unread",
          status === "pending" && "bg-violet",
          status === "unsubscribed" && "bg-muted-foreground/50",
          status === "bounced" && "bg-destructive",
        )}
      />
      {statusName(status)}
    </span>
  );
}

function ConfirmBox({ name, defaultChecked, children }: { name: string; defaultChecked?: boolean; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm">
      <Checkbox name={name} defaultChecked={defaultChecked} className="mt-0.5" />
      <span className="grid gap-0.5">{children}</span>
    </label>
  );
}

/** Who a list's confirmation emails come from: chosen by admins among verified senders, shown to others. */
export type SenderChoice = {
  /** The list's sender now, if it has one. */
  current: { id: string; label: string } | null;
  /** Verified senders an admin can choose. */
  options: { value: string; label: string }[];
  canChoose: boolean;
};

function senderField(sender: SenderChoice) {
  const label = t({ id: "lists.sender", message: "Sender" });
  const hint = t({ id: "lists.sender_hint", message: "Confirmation emails come from this address, through Cloudflare. Campaigns use it by default." });
  if (!sender.canChoose)
    return (
      <div className="grid gap-1 text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground">
          {sender.current?.label ?? t({ id: "lists.sender_none", message: "None" })} ·{" "}
          {t({ id: "lists.sender_admins_choose", message: "Only admins choose it." })}
        </span>
      </div>
    );
  const options = [...sender.options];
  if (sender.current && !options.some((o) => o.value === sender.current!.id)) options.push({ value: sender.current.id, label: sender.current.label });
  if (options.length === 0)
    return (
      <div className="grid gap-1 text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground">
          {t({ id: "lists.no_senders", message: "Create an active mailbox in Admin → Mailboxes, then choose it here." })}{" "}
          <a href="/campaigns/settings/senders" className="font-medium text-foreground underline underline-offset-4 hover:no-underline focus-visible:outline-2 focus-visible:outline-violet">
            {t({ id: "lists.open_campaign_settings", message: "Open Campaigns → Settings" })}
          </a>
        </span>
      </div>
    );
  return (
    <Field label={label} hint={hint}>
      <FormSelect
        name="sender_id"
        aria-label={label}
        defaultValue={sender.current?.id ?? "none"}
        options={[{ value: "none", label: t({ id: "lists.sender_none", message: "None" }) }, ...options]}
      />
    </Field>
  );
}

function listFields(list?: { name: string; description: string; confirm: boolean }, sender?: SenderChoice) {
  return (
    <>
      <Field label={t({ id: "lists.name", message: "Name" })} hint={t({ id: "lists.name_hint", message: "People see it on the subscribe page and in every campaign's footer." })}>
        <NameInput name="name" defaultValue={list?.name} required autoFocus maxLength={120} />
      </Field>
      <Field label={t({ id: "lists.description", message: "Description" })} hint={t({ id: "lists.description_hint", message: "What subscribers get, and how often. Shown on the subscribe page." })}>
        <Textarea name="description" defaultValue={list?.description} rows={3} maxLength={1000} />
      </Field>
      <ConfirmBox name="confirm" defaultChecked={list ? list.confirm : false}>
        <span className="font-medium">{t({ id: "lists.confirm_label", message: "Ask people who subscribe on the page to confirm by email" })}</span>
        <span className="text-xs text-muted-foreground">
          {t({
            id: "lists.confirm_hint",
            message: "Off: people who subscribe on the page are on the list at once. On: they're on it once they click the link in an email, which keeps typos, bots and addresses typed by someone else off it. People you add yourself or through the API are never asked.",
          })}
        </span>
      </ConfirmBox>
      {sender && senderField(sender)}
    </>
  );
}

/* ---------- All lists ---------- */

function NewListDialog({ big }: { big?: boolean }) {
  return (
    <FormDialog
      trigger={
        <Button size={big ? "default" : "sm"}>
          <Plus /> {t({ id: "lists.new", message: "New list" })}
        </Button>
      }
      title={t({ id: "lists.new", message: "New list" })}
      description={t({ id: "lists.new_hint", message: "Something people subscribe to, such as Product updates or a monthly newsletter." })}
      action={createListAction}
      submitLabel={t({ id: "lists.create", message: "Create list" })}
      wide
    >
      {listFields()}
    </FormDialog>
  );
}

/** Every list on the instance, with how many people are on it. */
export function ListsView({ lists }: { lists: ListSummary[] }) {
  return (
    <>
      <PageHeader
        title={t({ id: "lists.title", message: "Lists" })}
        sub={t({ id: "lists.sub", message: "What people subscribe to. Campaigns are sent to one or more lists." })}
      >
        {lists.length > 0 && <NewListDialog />}
      </PageHeader>
      {lists.length === 0 ? (
        <div className="grid place-items-center rounded-lg border border-dashed px-6 py-20 text-center">
          <div className="max-w-sm">
            <Users className="mx-auto mb-3 size-8 text-muted-foreground" aria-hidden="true" />
            <div className="text-lg font-semibold">{t({ id: "lists.empty", message: "No lists yet" })}</div>
            <p className="mt-1 mb-5 text-sm text-muted-foreground">
              {t({ id: "lists.empty_hint", message: "Create a list, then add the people who agreed to receive it, by hand or from your product through the API." })}
            </p>
            <NewListDialog big />
          </div>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {lists.map((l) => (
            <li key={l.id}>
              <a
                href={`/lists/${l.id}`}
                className="group flex h-full flex-col rounded-lg border bg-card p-5 transition-colors hover:border-foreground/25 hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-violet motion-safe:transition-[colors,transform] motion-safe:active:scale-[0.99]"
              >
                <span className="truncate text-base font-semibold">{l.name}</span>
                {l.description && <span className="mt-1 line-clamp-2 text-sm text-muted-foreground">{l.description}</span>}
                <span className="mt-auto flex flex-wrap items-baseline gap-x-3 gap-y-1 pt-4 text-sm">
                  <span className="text-2xl font-semibold tabular-nums">{num(l.counts.subscribed)}</span>
                  <span className="text-muted-foreground">{t({ id: "lists.subscribed_lower", message: plural(l.counts.subscribed, { one: "subscriber", other: "subscribers" }) })}</span>
                  {l.counts.pending > 0 && (
                    <span className="text-xs text-muted-foreground">{t({ id: "lists.count_pending", message: plural(l.counts.pending, { one: "# waiting", other: "# waiting" }) })}</span>
                  )}
                  {l.counts.unsubscribed > 0 && (
                    <span className="text-xs text-muted-foreground">
                      {t({ id: "lists.count_unsubscribed", message: plural(l.counts.unsubscribed, { one: "# left", other: "# left" }) })}
                    </span>
                  )}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/* ---------- One list ---------- */

export type ListViewProps = {
  list: { id: string; name: string; description: string; confirm: boolean };
  counts: Counts;
  fields: ListField[];
  members: MemberItem[];
  /** How many match the search and filter, over every page. */
  total: number;
  page: number;
  pageSize: number;
  q: string;
  status: MemberStatus | null;
  languages: LanguageOption[];
  sender: SenderChoice;
  /** The public subscribe page, and why it can't take subscriptions if it can't. */
  subscribe: { url: string; problem: SendingProblem | null };
  /** Just created, and the first one: congratulates. */
  first?: boolean;
};

/** The form to paste on another site: it posts to the list's subscribe page. Its words are the reader's language. */
export function embedSnippet(url: string) {
  const email = t({ id: "list_page.email_placeholder", message: "you@example.com" });
  const first = t({ id: "list_page.first_name", message: "First name" });
  const button = t({ id: "list_page.subscribe", message: "Subscribe" });
  const hint = (words: string) => `placeholder=${JSON.stringify(words)}`;
  return `<form method="post" action="${url}">
  <input type="email" name="email" required ${hint(email)}>
  <input type="text" name="first_name" ${hint(first)}>
  <button type="submit">${button}</button>
</form>`;
}

function problemText(p: SendingProblem) {
  return {
    no_sender: t({ id: "lists.problem_no_sender", message: "The list has no sender. An admin chooses one in the list's settings." }),
    sender_unverified: t({ id: "lists.problem_unverified", message: "Choose an active mailbox as the sender." }),
  }[p];
}

function SubscribePageSection({ confirm, subscribe }: { confirm: boolean; subscribe: { url: string; problem: SendingProblem | null } }) {
  const closed = confirm && subscribe.problem;
  return (
    <Section
      id="subscribe-page"
      title={t({ id: "lists.subscribe_page", message: "Subscribe page" })}
      description={t({
        id: "lists.subscribe_page_hint",
        message: "A public page where people subscribe themselves, protected against bots. Share its link, or paste the form on your own site.",
      })}
    >
      <div className="grid gap-5">
        {closed && (
          <div role="status" className="flex gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
            <span>
              <span className="font-medium">{t({ id: "lists.page_closed", message: "Not accepting subscriptions yet: confirmation emails can't be sent." })}</span>{" "}
              <span className="text-muted-foreground">{problemText(subscribe.problem!)}</span>
            </span>
          </div>
        )}
        <div className="grid gap-1.5">
          <span className="text-sm font-medium">{t({ id: "lists.page_link", message: "Link" })}</span>
          <div className="flex flex-wrap gap-2">
            <Input readOnly value={subscribe.url} aria-label={t({ id: "lists.page_link", message: "Link" })} className="min-w-0 flex-1 font-mono text-xs" />
            <CopyButton text={subscribe.url} />
            <Button asChild variant="outline">
              <a href={subscribe.url} target="_blank" rel="noopener">
                <ExternalLink /> {t({ id: "lists.page_open", message: "Open" })}
              </a>
            </Button>
          </div>
        </div>
        <div className="grid gap-1.5">
          <div className="flex items-end justify-between gap-3">
            <span className="text-sm font-medium">{t({ id: "lists.embed", message: "Form for your site" })}</span>
            <CopyButton text={embedSnippet(subscribe.url)} />
          </div>
          <pre className="overflow-x-auto rounded-md border bg-muted/50 p-3 text-xs leading-relaxed">
            <code>{embedSnippet(subscribe.url)}</code>
          </pre>
          <span className="text-xs text-muted-foreground">
            {t({
              id: "lists.embed_hint",
              message: "Style it as you like. After subscribing, people see a thank-you page here. last_name and language (en, fr) are accepted too; without language, the browser's is used.",
            })}
          </span>
        </div>
      </div>
    </Section>
  );
}

function subscriberFields(listId: string, fields: ListField[], languages: LanguageOption[], m?: MemberItem) {
  return (
    <>
      <input type="hidden" name="list_id" value={listId} />
      {m && <input type="hidden" name="subscriber_id" value={m.id} />}
      <Field label={t({ id: "lists.email", message: "Email" })}>
        <Input name="email" type="email" defaultValue={m?.email} required autoFocus={!m} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t({ id: "lists.first_name", message: "First name" })}>
          <Input name="first_name" defaultValue={m?.firstName} maxLength={200} />
        </Field>
        <Field label={t({ id: "lists.last_name", message: "Last name" })}>
          <Input name="last_name" defaultValue={m?.lastName} maxLength={200} />
        </Field>
      </div>
      <Field
        label={t({ id: "lists.language", message: "Language" })}
        hint={t({ id: "lists.language_hint", message: "Campaigns written in this language reach them in it; otherwise they get the default version." })}
      >
        <FormSelect
          name="language"
          aria-label={t({ id: "lists.language", message: "Language" })}
          defaultValue={m?.language ?? "none"}
          options={[{ value: "none", label: t({ id: "lists.language_none", message: "Not set" }) }, ...languages]}
        />
      </Field>
      {fields.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          {fields.map((f) => {
            const value = m?.fields[f.key];
            // A value saved under another type (another list's field with the same variable, or this one before
            // its type changed) shows as text: a number or date input would show it empty, and saving would erase it.
            const fits = value === undefined || (f.type === "number" ? typeof value === "number" : f.type === "date" ? /^\d{4}-\d{2}-\d{2}$/.test(String(value)) : true);
            const type = fits ? f.type : "text";
            return (
              <Field key={f.key} label={f.label}>
                <Input
                  name={`field_${f.key}`}
                  type={type === "date" ? "date" : type === "number" ? "number" : "text"}
                  step={type === "number" ? "any" : undefined}
                  defaultValue={value === undefined ? undefined : String(value)}
                />
              </Field>
            );
          })}
        </div>
      )}
    </>
  );
}

function FieldsSection({ listId, fields }: { listId: string; fields: ListField[] }) {
  return (
    <Section
      title={t({ id: "lists.fields", message: "Fields" })}
      description={t({
        id: "lists.fields_hint",
        message: `What else you keep about subscribers, beyond their email, name and language. Each field is a variable in campaigns, such as ${variable("company")}.`,
      })}
      action={
        <FormDialog
          trigger={
            <Button variant="outline" size="sm">
              <Plus /> {t({ id: "lists.add_field", message: "Add field" })}
            </Button>
          }
          title={t({ id: "lists.add_field", message: "Add field" })}
          action={addFieldAction}
          submitLabel={t({ id: "lists.add_field", message: "Add field" })}
        >
          <input type="hidden" name="list_id" value={listId} />
          <Field label={t({ id: "lists.field_name", message: "Name" })}>
            <Input name="label" required autoFocus maxLength={60} placeholder={t({ id: "lists.field_name_example", message: "Company" })} />
          </Field>
          <Field
            label={t({ id: "lists.field_variable", message: "Variable" })}
            hint={t({ id: "lists.field_variable_hint", message: "Leave empty to make it from the name (Company size → company_size)." })}
          >
            <Input name="key" maxLength={32} pattern="[a-z][a-z0-9_]*" className="font-mono" />
          </Field>
          <Field label={t({ id: "lists.field_type", message: "Type" })}>
            <FormSelect
              name="type"
              aria-label={t({ id: "lists.field_type", message: "Type" })}
              defaultValue="text"
              options={(["text", "number", "date"] as const).map((k) => ({ value: k, label: typeName(k) }))}
            />
          </Field>
        </FormDialog>
      }
    >
      {fields.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t({ id: "lists.no_fields", message: `No extra fields. Every subscriber has ${variable("email")}, ${variable("first_name")} and ${variable("last_name")}.` })}
        </p>
      ) : (
        <ul className="divide-y rounded-md border">
          {fields.map((f) => (
            <li key={f.key} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate font-medium">{f.label}</span>
              <code className="rounded-sm bg-muted px-1.5 py-0.5 text-xs">{variable(f.key)}</code>
              <span className="w-16 text-xs text-muted-foreground">{typeName(f.type)}</span>
              <ActionButton
                variant="ghost"
                size="icon"
                className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                action={removeFieldAction}
                args={[listId, f.key]}
                aria-label={t({ id: "lists.remove_field", message: `Remove ${f.label}` })}
              >
                <Trash2 />
              </ActionButton>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** A list: its counts, its subscribers (searched, filtered, a page at a time), its fields and settings. */
export function ListView({ list, counts, fields, members, total, page, pageSize, q, status, languages, sender, subscribe, first }: ListViewProps) {
  const all = counts.subscribed + counts.pending + counts.unsubscribed + counts.bounced;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: { q?: string; status?: MemberStatus | null; page?: number }) => {
    const u = new URLSearchParams();
    const qq = p.q ?? q;
    const ss = p.status === undefined ? status : p.status;
    if (qq) u.set("q", qq);
    if (ss) u.set("status", ss);
    if (p.page && p.page > 1) u.set("page", String(p.page));
    const s = u.toString();
    return `/lists/${list.id}${s ? `?${s}` : ""}`;
  };
  const languageName = (code: string | null) => languages.find((l) => l.value === code)?.label ?? "";
  const addForm = {
    title: t({ id: "lists.add_subscriber", message: "Add subscriber" }),
    description: t({ id: "lists.add_subscriber_hint", message: "They're subscribed at once, with no confirmation email." }),
    action: addSubscriberAction,
    submitLabel: t({ id: "lists.add", message: "Add" }),
    wide: true,
    children: (
      <>
        {subscriberFields(list.id, fields, languages)}
        <ConfirmBox name="consent">
          <span className="font-medium">{t({ id: "lists.consent", message: "This person agreed to receive this list" })}</span>
          <span className="text-xs text-muted-foreground">
            {t({ id: "lists.consent_hint", message: "For example by signing up in your product. Mailing people who never agreed gets your domain filtered as spam." })}
          </span>
        </ConfirmBox>
      </>
    ),
  };
  const filters: (MemberStatus | null)[] = [null, "subscribed", "pending", "unsubscribed", "bounced"];

  return (
    <>
      <FirstTime
        show={!!first}
        title={t({ id: "first.list_title", message: "You created your first list!" })}
        hint={t({ id: "first.list_hint", message: `${list.name} is ready. Here is the way to your first campaign.` })}
        steps={[
          { title: t({ id: "first.step_list", message: "Create a list" }), hint: "" },
          { title: t({ id: "first.step_people", message: "Add the people who agreed to receive it" }), hint: t({ id: "first.step_people_hint", message: "By hand, from a CSV file, or with the list's subscribe page." }) },
          { title: t({ id: "first.step_campaign", message: "Write a campaign and send it to them" }), hint: t({ id: "first.step_campaign_hint", message: "In Campaigns, from a blank page or a ready template." }) },
        ]}
        next={{ label: t({ id: "first.add_people", message: "Add your first subscriber" }), form: addForm }}
      />
      {/* One main action and ⋮ for the rest: on a phone the main one fills the width; from sm, both sit right of the title. */}
      <PageHeader
        className="sm:flex-nowrap"
        actionsClassName="w-full flex-nowrap sm:w-auto"
        title={list.name}
        back={{ href: "/lists", label: t({ id: "lists.title", message: "Lists" }) }}
        sub={list.description || subscribedCount(counts.subscribed)}
      >
        <FormDialog
          trigger={
            <Button className="max-sm:flex-1">
              <Plus /> {t({ id: "lists.add_subscriber", message: "Add subscriber" })}
            </Button>
          }
          {...addForm}
        />
        <ListMenu
          listId={list.id}
          listName={list.name}
          fields={fields}
          settings={
            <>
              <input type="hidden" name="id" value={list.id} />
              {listFields(list, sender)}
            </>
          }
        />
      </PageHeader>

      <div className="flex flex-col gap-6">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {(["subscribed", "pending", "unsubscribed", "bounced"] as const).map((s) => (
            <div key={s} className="rounded-lg border bg-card px-4 py-3">
              <dt className="text-xs text-muted-foreground">{statusName(s)}</dt>
              <dd className="text-2xl font-semibold tabular-nums">{num(counts[s])}</dd>
            </div>
          ))}
        </dl>

        <Section
          id="subscribers"
          title={t({ id: "lists.subscribers", message: "Subscribers" })}
          description={
            all === 0
              ? t({ id: "lists.no_subscribers_hint", message: "Nobody yet. Add people who agreed to receive this list, or send them from your product through the API." })
              : undefined
          }
        >
          {all > 0 && (
            <div className="mb-4 flex flex-col gap-3">
              <form method="get" action={`/lists/${list.id}#subscribers`} role="search" className="relative w-full sm:w-96">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                {status && <input type="hidden" name="status" value={status} />}
                <Input
                  name="q"
                  type="search"
                  defaultValue={q}
                  className="pl-9"
                  aria-label={t({ id: "lists.search", message: "Search subscribers" })}
                  placeholder={t({ id: "lists.search_placeholder", message: "Search by email or name" })}
                />
              </form>
              <nav aria-label={t({ id: "lists.filter", message: "Filter by status" })} className="flex flex-wrap gap-1.5">
                {filters.map((f) => (
                  <SectionLink
                    key={f ?? "all"}
                    section="subscribers"
                    href={href({ status: f, page: 1 })}
                    aria-current={status === f ? "page" : undefined}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-medium transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-violet",
                      status === f && "border-foreground bg-foreground text-background hover:bg-foreground/90",
                    )}
                  >
                    {f ? statusName(f) : t({ id: "lists.filter_all", message: "Everyone" })}
                    <span className="ml-1.5 tabular-nums opacity-70">{num(f ? counts[f] : all)}</span>
                  </SectionLink>
                ))}
              </nav>
            </div>
          )}

          {all > 0 && members.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t({ id: "lists.no_match", message: "Nobody matches." })}</p>
          ) : (
            members.length > 0 && (
              <Table pin={1}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t({ id: "lists.person", message: "Person" })}</TableHead>
                    <TableHead>{t({ id: "lists.status", message: "Status" })}</TableHead>
                    <TableHead>{t({ id: "lists.language", message: "Language" })}</TableHead>
                    <TableHead>{t({ id: "lists.added", message: "Added" })}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.map((m) => {
                    const name = [m.firstName, m.lastName].filter(Boolean).join(" ");
                    const active = m.status === "subscribed" || m.status === "pending";
                    return (
                      <TableRow key={m.id}>
                        <TableCell className="min-w-44 max-w-[60vw] whitespace-normal lg:max-w-none">
                          <span className="block font-medium [overflow-wrap:anywhere]">{name || m.email}</span>
                          {name && <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">{m.email}</span>}
                        </TableCell>
                        <TableCell>
                          <StatusPill status={m.status} />
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">{languageName(m.language)}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {m.date} <span className="text-xs">· {sourceName(m.source)}</span>
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          <FormDialog
                            trigger={
                              <Button variant="ghost" size="sm">
                                {t({ id: "lists.edit", message: "Edit" })}
                              </Button>
                            }
                            title={t({ id: "lists.edit_subscriber", message: `Edit ${name || m.email}` })}
                            action={updateSubscriberAction}
                            submitLabel={t({ id: "lists.save", message: "Save" })}
                            wide
                          >
                            {subscriberFields(list.id, fields, languages, m)}
                          </FormDialog>
                          {active && (
                            <ConfirmAction
                              trigger={
                                <Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive">
                                  {t({ id: "lists.unsubscribe", message: "Unsubscribe" })}
                                </Button>
                              }
                              title={t({ id: "lists.unsubscribe_title", message: `Unsubscribe ${m.email}?` })}
                              description={t({
                                id: "lists.unsubscribe_body",
                                message: "They stop getting this list's campaigns. You can't subscribe them again: only they can, from the subscribe page.",
                              })}
                              confirmLabel={t({ id: "lists.unsubscribe", message: "Unsubscribe" })}
                              action={unsubscribeAction}
                              args={[list.id, m.id]}
                            />
                          )}
                          <ConfirmAction
                            trigger={
                              <Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive">
                                {t({ id: "lists.erase", message: "Erase" })}
                              </Button>
                            }
                            title={t({ id: "lists.erase_title", message: `Erase ${m.email}?` })}
                            description={t({
                              id: "lists.erase_body",
                              message: "For someone who asked you to delete their data. They're removed from every list with all their details. Only a fingerprint of the address is kept, so an import or the API can't add them again.",
                            })}
                            confirmLabel={t({ id: "lists.erase", message: "Erase" })}
                            confirmText={m.email}
                            action={eraseSubscriberAction}
                            args={[list.id, m.id]}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )
          )}

          {pages > 1 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm text-muted-foreground">{peopleCount(total)}</span>
              <Pager page={page} pages={pages} href={(p) => href({ page: p })} section="subscribers" />
            </div>
          )}
        </Section>

        <FieldsSection listId={list.id} fields={fields} />

        <SubscribePageSection confirm={list.confirm} subscribe={subscribe} />

        <Section
          tone="danger"
          title={t({ id: "lists.delete_title", message: "Delete this list" })}
          description={t({
            id: "lists.delete_hint",
            message: "Removes the list and who is on it. People on no other list are removed too. Campaigns already sent keep their numbers.",
          })}
        >
          <ConfirmAction
            trigger={
              <Button variant="destructive">
                <Trash2 /> {t({ id: "lists.delete", message: "Delete list" })}
              </Button>
            }
            title={t({ id: "lists.delete_confirm_title", message: `Delete ${list.name}?` })}
            description={t({ id: "lists.delete_confirm_body", message: plural(all, { one: "# person is on it. This can't be undone.", other: "# people are on it. This can't be undone." }) })}
            confirmLabel={t({ id: "lists.delete", message: "Delete list" })}
            confirmText={list.name}
            action={deleteListAction}
            args={[list.id]}
          />
        </Section>
      </div>
    </>
  );
}
