"use client";

import { useLexicalComposerContext } from "@lexical/react/LexicalComposerContext";
import { $createRangeSelection, $getNodeByKey, $getRoot, $getSelection, $isRangeSelection, $isTextNode, $setSelection, type BaseSelection } from "lexical";
import { Braces, Eye, Plus, RefreshCw, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, useTransition } from "react";
import { countRecipientsQuery, previewCampaignQuery, saveCampaignAction } from "@/app/actions/campaigns";
import { FormError, useServerAction } from "@/app/components/action-form";
import { CampaignConditions } from "@/app/components/campaign-conditions";
import { CampaignHeaderImage } from "@/app/components/campaign-header-image";
import { FormSelect, type Option } from "@/app/components/form-select";
import { Field } from "@/app/components/section";
import { RichEditor } from "@/app/components/rich-editor";
import { Button } from "@/app/components/ui/button";
import { Checkbox } from "@/app/components/ui/checkbox";
import { Input } from "@/app/components/ui/input";
import { Switch } from "@/app/components/ui/switch";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/app/components/ui/dropdown-menu";
import { Hint } from "@/app/components/ui/tooltip";
import { type EditorVariable, endsWithBraces, VariablePicker } from "@/app/components/variable-picker";
import type { Condition, Field as ListField } from "@/lib/campaign-conditions";
import type { Rendered } from "@/lib/campaign-render";
import { dateLocale } from "@/lib/util";
import { cn } from "@/lib/utils";
import { plural, t } from "@lingui/core/macro";

/*
 * The campaign editor (PRD 16, items 19–22): settings, lists and the content of each language version, with
 * variables and a preview as a chosen subscriber. One form; Save posts it whole (saveCampaignAction). Props only, so
 * stories draw it without a database.
 */

export const EDITOR_FORM = "campaign-form";

export type EditorVersion = { language: string; subject: string; preview: string; html: string; buttonLabel: string; buttonUrl: string };
export type { EditorVariable } from "@/app/components/variable-picker";

export type CampaignEditorProps = {
  campaign: {
    id: string;
    name: string;
    senderId: string | null;
    replyMailboxId: string | null;
    defaultLanguage: string;
    /** An uploaded image's id, an https address from before uploads, or ''. */
    headerImage: string;
    /** Where the page shows it from. */
    headerImageSrc: string;
    /** Each email loads its image from its own address, and the first load is recorded. Off by default. */
    trackOpens: boolean;
    batchSize: number | null;
    intervalMinutes: number | null;
  };
  versions: EditorVersion[];
  /** Every list, with how many are subscribed; `chosen` are the campaign's. */
  lists: { id: string; name: string; subscribed: number }[];
  chosen: string[];
  /** Verified senders, and the mailboxes this person can open (plus the one chosen, if they can't). */
  senders: Option[];
  mailboxes: Option[];
  languages: Option[];
  /** The list fields people can be greeted with, besides first name, last name and email. */
  fields: EditorVariable[];
  recipients: number;
  /** People on the chosen lists before the conditions. */
  onLists: number;
  /** Each list's fields, by list id: the conditions offer those of the lists chosen. */
  listFields: Record<string, ListField[]>;
  /** Only people matching all of these (PRD 19). */
  conditions: Condition[];
  /** People on the chosen lists who match, to preview as. */
  people: Option[];
  pace: { batchSize: number; intervalMinutes: number; maxBatch: number; minInterval: number };
  /** Names for the preview's footer. */
  listName: string;
  senderName: string;
  /** False once it has started: everything is read-only. */
  editable: boolean;
};

/** In the page's language, the same on the server and in the browser (no flash when the page takes over). */
const num = (n: number) => n.toLocaleString(dateLocale());

/** The Variable button in the message's toolbar: the picker, inserting where the cursor was. */
function ToolbarVariable({ fields }: { fields: EditorVariable[] }) {
  const [editor] = useLexicalComposerContext();
  const [open, setOpen] = useState(false);
  const kept = useRef<BaseSelection | null>(null);
  const label = t({ id: "campaigns.insert_variable", message: "Insert a variable" });
  return (
    <VariablePicker
      open={open}
      onOpenChange={(o) => {
        // The picker takes the focus: keep where the cursor was, to insert there.
        if (o) kept.current = editor.getEditorState().read(() => $getSelection()?.clone() ?? null);
        setOpen(o);
        if (!o) editor.focus();
      }}
      fields={fields}
      onInsert={(token) =>
        editor.update(() => {
          const sel = kept.current;
          if ($isRangeSelection(sel) && $getNodeByKey(sel.anchor.key)?.isAttached() && $getNodeByKey(sel.focus.key)?.isAttached()) {
            $setSelection(sel);
            sel.insertText(token);
          } else $getRoot().selectEnd().insertText(token);
        })
      }
      trigger={
        <Button type="button" variant="ghost" size="sm" onMouseDown={(e) => e.preventDefault()} aria-label={label} className="h-7 gap-1.5 rounded-full px-2.5 text-xs text-muted-foreground hover:text-foreground">
          <Braces className="size-3.5" /> {t({ id: "campaigns.variable", message: "Variable" })}
        </Button>
      }
    />
  );
}

/** Typing {{ in the message opens the picker at the cursor; what's picked replaces the {{. */
function BracesInEditor({ fields }: { fields: EditorVariable[] }) {
  const [editor] = useLexicalComposerContext();
  const [open, setOpen] = useState(false);
  const at = useRef<{ key: string; offset: number } | null>(null);
  const caret = useRef<DOMRect | null>(null);
  useEffect(
    () =>
      editor.registerUpdateListener(({ editorState, prevEditorState, dirtyLeaves, tags }) => {
        if (!dirtyLeaves.size || tags.has("historic") || tags.has("paste")) return;
        const typed = (state: typeof editorState) =>
          state.read(() => {
            const sel = $getSelection();
            if (!$isRangeSelection(sel) || !sel.isCollapsed() || sel.anchor.type !== "text") return null;
            const node = sel.anchor.getNode();
            return endsWithBraces(node.getTextContent().slice(0, sel.anchor.offset)) ? { key: node.getKey(), offset: sel.anchor.offset } : null;
          });
        const now = typed(editorState);
        if (!now || typed(prevEditorState)) return;
        at.current = now;
        const range = window.getSelection()?.rangeCount ? window.getSelection()!.getRangeAt(0) : null;
        caret.current = range?.getBoundingClientRect() ?? null;
        setOpen(true);
      }),
    [editor],
  );
  return (
    <VariablePicker
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) editor.focus();
      }}
      anchor={() => caret.current ?? new DOMRect()}
      fields={fields}
      onInsert={(token) =>
        editor.update(() => {
          const where = at.current;
          const node = where ? $getNodeByKey(where.key) : null;
          if (where && $isTextNode(node) && node.isAttached() && node.getTextContent().slice(where.offset - 2, where.offset) === "{{") {
            const sel = $createRangeSelection();
            sel.anchor.set(where.key, where.offset - 2, "text");
            sel.focus.set(where.key, where.offset, "text");
            $setSelection(sel);
            sel.insertText(token);
          } else $getRoot().selectEnd().insertText(token);
        })
      }
    />
  );
}

/** A text input where variables go: typing {{ or the { } button opens the picker, which puts one where the cursor is. */
function VariableInput({
  name,
  defaultValue,
  fields,
  disabled,
  placeholder,
  label,
  type,
  maxLength = 300,
}: {
  name: string;
  defaultValue: string;
  fields: EditorVariable[];
  disabled?: boolean;
  placeholder?: string;
  label: string;
  type?: string;
  maxLength?: number;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  // Where to insert: [start, end) of what's replaced (the {{ just typed, or the selection).
  const span = useRef<[number, number]>([0, 0]);
  const caretRect = () => {
    const r = input.current?.getBoundingClientRect() ?? new DOMRect();
    return new DOMRect(r.left, r.top, Math.min(r.width, 288), r.height);
  };
  const keep = () => {
    const el = input.current;
    if (!el) return;
    const at = el.selectionStart ?? el.value.length;
    span.current = [at, el.selectionEnd ?? at];
  };
  const insert = (token: string) => {
    const el = input.current;
    if (!el) return;
    const [a, b] = span.current;
    el.value = el.value.slice(0, a) + token + el.value.slice(b);
    el.focus();
    el.setSelectionRange(a + token.length, a + token.length);
  };
  const buttonLabel = t({ id: "campaigns.insert_variable", message: "Insert a variable" });
  return (
    <div className="flex items-center gap-1">
      <Input
        ref={input}
        name={name}
        type={type}
        defaultValue={defaultValue}
        disabled={disabled}
        placeholder={placeholder}
        aria-label={label}
        maxLength={maxLength}
        onInput={(e) => {
          const el = e.currentTarget;
          const at = el.selectionStart ?? el.value.length;
          if ((e.nativeEvent as InputEvent).inputType === "insertText" && endsWithBraces(el.value.slice(0, at))) {
            span.current = [at - 2, at];
            setOpen(true);
          }
        }}
      />
      {!disabled && (
        <VariablePicker
          open={open}
          onOpenChange={(o) => {
            if (o) keep();
            setOpen(o);
            if (!o) input.current?.focus();
          }}
          anchor={caretRect}
          fields={fields}
          onInsert={insert}
          trigger={
            <Button type="button" variant="ghost" size="icon-sm" aria-label={buttonLabel} title={buttonLabel} className="rounded-full">
              <Braces />
            </Button>
          }
        />
      )}
    </div>
  );
}

export function CampaignEditor(p: CampaignEditorProps) {
  const form = useRef<HTMLFormElement>(null);
  const reduce = useReducedMotion();
  const [versions, setVersions] = useState(p.versions.map((v) => v.language));
  const [lang, setLang] = useState(p.campaign.defaultLanguage);
  const [defaultLanguage, setDefaultLanguage] = useState(p.campaign.defaultLanguage);
  const [recipients, setRecipients] = useState(p.recipients);
  const [onLists, setOnLists] = useState(p.onLists);
  const [people, setPeople] = useState(p.people);
  const [chosenLists, setChosenLists] = useState(p.chosen);
  const conditions = useRef<Condition[]>(p.conditions);
  const recountTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The fields of the lists chosen now, each key once.
  const segmentFields = [...new Map(chosenLists.flatMap((id) => p.listFields[id] ?? []).map((f) => [f.key, f])).values()];
  const [counting, startCount] = useTransition();
  const [preview, setPreview] = useState<Rendered | null>(null);
  const [previewing, startPreview] = useTransition();
  const [person, setPerson] = useState<string>("sample");
  const { run, pending, error } = useServerAction(saveCampaignAction);
  const nameOf = (l: string) => p.languages.find((o) => o.value === l)?.label ?? l;
  const missing = p.languages.filter((o) => !versions.includes(o.value));
  const initial = (l: string) => p.versions.find((v) => v.language === l) ?? { language: l, subject: "", preview: "", html: "", buttonLabel: "", buttonUrl: "" };
  const ro = !p.editable;

  const recount = () => {
    const ids = new FormData(form.current!).getAll("list_ids").map(String);
    setChosenLists(ids);
    startCount(async () => {
      const r = await countRecipientsQuery(ids, conditions.current);
      if (r && typeof r === "object" && "recipients" in r) {
        setRecipients(r.recipients);
        setOnLists(r.onLists);
        setPeople(r.people);
      }
    });
  };
  // While a value is typed, a moment after the last key.
  const recountSoon = (c: Condition[]) => {
    conditions.current = c;
    if (recountTimer.current) clearTimeout(recountTimer.current);
    recountTimer.current = setTimeout(recount, 350);
  };

  const refreshPreview = () => {
    // Read from the fields themselves: once a campaign has started they're disabled, and FormData leaves those out.
    const s = (k: string) => {
      const el = form.current?.elements.namedItem(k);
      return el && "value" in el ? String(el.value) : "";
    };
    startPreview(async () => {
      const r = await previewCampaignQuery({
        campaignId: p.campaign.id,
        language: lang,
        defaultLanguage,
        subscriberId: person === "sample" ? null : person,
        listName: p.listName,
        senderName: p.senderName,
        versions: Object.fromEntries(
          versions.map((l) => [
            l,
            { subject: s(`subject_${l}`), preview: s(`preview_${l}`), html: s(`html_${l}`), buttonLabel: s(`button_label_${l}`), buttonUrl: s(`button_url_${l}`) },
          ]),
        ),
      });
      if (r) {
        setPreview(r);
        // Previewing as someone who gets another version: that version's tab opens, so what's edited is what's seen.
        if (r.language !== lang) setLang(r.language);
      }
    });
  };

  return (
    <form
      id={EDITOR_FORM}
      ref={form}
      className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ro) run(new FormData(e.currentTarget));
      }}
    >
      <input type="hidden" name="id" value={p.campaign.id} />
      {versions.map((v) => (
        <input key={v} type="hidden" name="languages" value={v} />
      ))}

      <div className="grid min-w-0 gap-6">
        {/* The content, one version per language. */}
        <section className="min-w-0 rounded-lg border bg-card" aria-labelledby="campaign-content">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6">
            <h2 id="campaign-content" className="text-base font-semibold">{t({ id: "campaigns.content", message: "Content" })}</h2>
            <div role="tablist" aria-label={t({ id: "campaigns.versions", message: "Language versions" })} className="flex flex-wrap items-center gap-1">
              {versions.map((v) => (
                <span key={v} className="relative inline-flex">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={lang === v}
                    onClick={() => setLang(v)}
                    className={cn(
                      "h-8 rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-violet",
                      lang === v ? "bg-foreground text-background" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    {nameOf(v)}
                    {v === defaultLanguage && <span className="ml-1.5 text-[11px] opacity-70">{t({ id: "campaigns.default_short", message: "default" })}</span>}
                  </button>
                  {!ro && v !== defaultLanguage && lang === v && (
                    <Hint label={t({ id: "campaigns.remove_version", message: `Remove the ${nameOf(v)} version` })}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="ml-0.5 rounded-full text-destructive hover:text-destructive"
                        aria-label={t({ id: "campaigns.remove_version", message: `Remove the ${nameOf(v)} version` })}
                        onClick={() => {
                          setVersions((all) => all.filter((x) => x !== v));
                          setLang(defaultLanguage);
                        }}
                      >
                        <X />
                      </Button>
                    </Hint>
                  )}
                </span>
              ))}
              {!ro && missing.length > 0 && (
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="outline" size="sm">
                      <Plus /> {t({ id: "campaigns.add_version", message: "Language" })}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {missing.map((o) => (
                      <DropdownMenuItem
                        key={o.value}
                        onSelect={() => {
                          setVersions((all) => [...all, o.value]);
                          setLang(o.value);
                        }}
                      >
                        {o.label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </div>
          {/* Every version stays in the form (hidden when another is shown), so Save posts them all. */}
          {versions.map((v) => {
            const init = initial(v);
            return (
              <div key={v} hidden={lang !== v} className="grid gap-4 px-4 pt-4 pb-5 sm:px-6 sm:pb-6">
                <Field label={t({ id: "campaigns.subject", message: "Subject" })}>
                  <VariableInput name={`subject_${v}`} defaultValue={init.subject} fields={p.fields} disabled={ro} label={t({ id: "campaigns.subject", message: "Subject" })} />
                </Field>
                <Field label={t({ id: "campaigns.preview_text", message: "Preview text" })} hint={t({ id: "campaigns.preview_text_hint", message: "Shown after the subject in most inboxes." })}>
                  <Input name={`preview_${v}`} defaultValue={init.preview} disabled={ro} maxLength={300} />
                </Field>
                <div className="grid gap-1.5">
                  <span className="text-sm font-medium">{t({ id: "campaigns.body", message: "Message" })}</span>
                  <div className={cn("overflow-hidden rounded-md border bg-background", ro && "pointer-events-none opacity-70")}>
                    <RichEditor
                      name={`html_${v}`}
                      initialHtml={init.html}
                      headings
                      label={t({ id: "campaigns.body", message: "Message" })}
                      bodyClassName="min-h-64"
                      toolbarEnd={!ro && <ToolbarVariable fields={p.fields} />}
                    >
                      {!ro && <BracesInEditor fields={p.fields} />}
                    </RichEditor>
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t({ id: "campaigns.button_label", message: "Button" })} hint={t({ id: "campaigns.button_hint", message: "Optional: a button after the message." })}>
                    <VariableInput name={`button_label_${v}`} defaultValue={init.buttonLabel} fields={p.fields} disabled={ro} maxLength={80} placeholder={t({ id: "campaigns.button_placeholder", message: "Read more" })} label={t({ id: "campaigns.button_label", message: "Button" })} />
                  </Field>
                  <Field label={t({ id: "campaigns.button_url", message: "Button link" })}>
                    <VariableInput name={`button_url_${v}`} type="url" defaultValue={init.buttonUrl} fields={p.fields} disabled={ro} placeholder={"https://"} label={t({ id: "campaigns.button_url", message: "Button link" })} />
                  </Field>
                </div>
              </div>
            );
          })}
        </section>

        {/* Who it goes to, from whom, and how fast: one field under another, in a single column. */}
        <section className="min-w-0 rounded-lg border bg-card" aria-labelledby="campaign-sending">
          <h2 id="campaign-sending" className="px-4 pt-4 text-base font-semibold sm:px-6">{t({ id: "campaigns.sending", message: "Sending" })}</h2>
          <div className="grid gap-4 px-4 pt-4 pb-5 sm:px-6 sm:pb-6">
            <Field label={t({ id: "campaigns.name", message: "Name" })} hint={t({ id: "campaigns.name_hint", message: "For your team only: subscribers never see it." })}>
              <Input name="name" defaultValue={p.campaign.name} required maxLength={120} disabled={ro} />
            </Field>
            <fieldset className="grid gap-2 outline-none" disabled={ro} data-goto="list_ids" tabIndex={-1}>
              <legend className="mb-1.5 text-sm font-medium">{t({ id: "campaigns.lists", message: "Lists" })}</legend>
              {p.lists.length === 0 && <p className="text-sm text-muted-foreground">{t({ id: "campaigns.no_lists", message: "No lists yet. Create one in Lists first." })}</p>}
              <div className="grid gap-2">
                {p.lists.map((l) => (
                  <label key={l.id} className="flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 text-sm transition-colors hover:bg-accent/40">
                    <Checkbox name="list_ids" value={l.id} defaultChecked={p.chosen.includes(l.id)} onCheckedChange={() => requestAnimationFrame(recount)} />
                    <span className="min-w-0 flex-1 truncate">{l.name}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{num(l.subscribed)}</span>
                  </label>
                ))}
              </div>
              <p className={cn("text-sm transition-opacity", counting && "opacity-50")} aria-live="polite">
                <span className="font-semibold tabular-nums">{t({ id: "campaigns.recipients", message: plural(recipients, { one: "# person", other: "# people" }) })}</span>{" "}
                {onLists !== recipients ? (
                  <span className="text-muted-foreground">{t({ id: "campaigns.recipients_of", message: `of ${num(onLists)} on these lists.` })}</span>
                ) : (
                  <span className="text-muted-foreground">{t({ id: "campaigns.recipients_hint", message: "subscribed, each counted once, without addresses that bounced or are on the do-not-send list." })}</span>
                )}
              </p>
            </fieldset>
            {(p.lists.length > 0 || p.conditions.length > 0) && (
              <CampaignConditions fields={segmentFields} languages={p.languages} initial={p.conditions} disabled={ro} onChange={recountSoon} />
            )}
            <div className="grid gap-4">
              <Field
                label={t({ id: "campaigns.sender", message: "From" })}
                hint={p.senders.some((o) => o.value !== "none") ? undefined : t({ id: "campaigns.no_senders", message: "Ask an admin to give you access to an active mailbox." })}
              >
                <FormSelect name="sender_id" options={p.senders} defaultValue={p.campaign.senderId ?? undefined} required={false} disabled={ro} placeholder={t({ id: "campaigns.choose_sender", message: "Choose a sender" })} aria-label={t({ id: "campaigns.sender", message: "From" })} />
              </Field>
              <Field label={t({ id: "campaigns.reply_to", message: "Replies go to" })} hint={t({ id: "campaigns.reply_to_hint", message: "A mailbox you can open. Replies land there, labelled with this campaign." })}>
                <FormSelect name="reply_mailbox_id" options={p.mailboxes} defaultValue={p.campaign.replyMailboxId ?? undefined} required={false} disabled={ro} placeholder={t({ id: "campaigns.choose_mailbox", message: "Choose a mailbox" })} aria-label={t({ id: "campaigns.reply_to", message: "Replies go to" })} />
              </Field>
            </div>
            <div className="grid gap-4">
              <Field label={t({ id: "campaigns.default_language", message: "Default language" })} hint={t({ id: "campaigns.default_language_hint", message: "People without a language, or in one you didn't write, get this version." })}>
                <FormSelect
                  key={versions.join(",")}
                  name="default_language"
                  options={p.languages.filter((o) => versions.includes(o.value))}
                  defaultValue={defaultLanguage}
                  disabled={ro}
                  onValueChange={setDefaultLanguage}
                  aria-label={t({ id: "campaigns.default_language", message: "Default language" })}
                />
              </Field>
              <CampaignHeaderImage campaignId={p.campaign.id} image={p.campaign.headerImage} src={p.campaign.headerImageSrc} editable={!ro} />
              <label className="flex items-start gap-3 text-sm">
                <Switch name="track_opens" defaultChecked={p.campaign.trackOpens} disabled={ro} className="mt-0.5" />
                <span>
                  <span className="font-medium">{t({ id: "campaigns.track_opens", message: "Track opens" })}</span>
                  <span className="block text-muted-foreground">
                    {t({ id: "campaigns.track_opens_hint", message: "Off by default. Each email loads its header image (or an invisible one) from an address of its own, and the first time it loads counts as opened. Approximate: Apple Mail loads images in advance, Gmail loads them once, many apps block them." })}
                  </span>
                </span>
              </label>
            </div>
            <fieldset className="grid gap-2" disabled={ro}>
              <legend className="mb-1.5 text-sm font-medium">{t({ id: "campaigns.pace", message: "Pace" })}</legend>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Input name="batch_size" type="number" min={1} max={p.pace.maxBatch} defaultValue={p.campaign.batchSize ?? ""} placeholder={String(p.pace.batchSize)} className="w-24" aria-label={t({ id: "campaigns.batch_size", message: "People per batch" })} />
                <span>{t({ id: "campaigns.pace_every", message: "people every" })}</span>
                <Input name="interval_minutes" type="number" min={p.pace.minInterval} defaultValue={p.campaign.intervalMinutes ?? ""} placeholder={String(p.pace.intervalMinutes)} className="w-24" aria-label={t({ id: "campaigns.interval", message: "Minutes between batches" })} />
                <span>{t({ id: "campaigns.pace_minutes", message: "minutes" })}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {t({ id: "campaigns.pace_hint", message: `Empty: the default, ${p.pace.batchSize} every ${p.pace.intervalMinutes} minutes. At most ${p.pace.maxBatch} a batch and at least ${p.pace.minInterval} minutes apart, as admins set.` })}
              </p>
            </fieldset>
          </div>
        </section>
        <FormError error={error} />
        {!ro && (
          <div className="flex items-center gap-2 max-md:hidden">
            <Button type="submit" disabled={pending}>{pending ? t({ id: "common.saving", message: "Saving…" }) : t({ id: "campaigns.save", message: "Save" })}</Button>
          </div>
        )}
      </div>

      {/* The preview, as one person will see it. */}
      <aside className="min-w-0 xl:sticky xl:top-6 xl:self-start" aria-labelledby="campaign-preview">
        <div className="rounded-lg border bg-card">
          <div className="grid grid-cols-1 gap-3 px-4 pt-4 pb-3">
            <h2 id="campaign-preview" className="flex items-center gap-2 text-base font-semibold">
              <Eye className="size-4" aria-hidden="true" /> {t({ id: "campaigns.preview", message: "Preview" })}
            </h2>
            <div className="flex min-w-0 items-center gap-2">
              <div className="min-w-0 flex-1">
                <FormSelect
                  name="preview_person"
                  key={people.map((o) => o.value).join(",")}
                  options={[{ value: "sample", label: t({ id: "campaigns.preview_sample", message: "Someone with no details (defaults)" }) }, ...people]}
                  defaultValue="sample"
                  onValueChange={setPerson}
                  required={false}
                  aria-label={t({ id: "campaigns.preview_as", message: "Preview as" })}
                />
              </div>
              <Hint label={t({ id: "campaigns.preview_refresh", message: "Show the preview" })}>
                <Button type="button" variant="outline" size="icon" className="rounded-full" onClick={refreshPreview} disabled={previewing} aria-label={t({ id: "campaigns.preview_refresh", message: "Show the preview" })}>
                  <RefreshCw className={cn(previewing && "motion-safe:animate-spin")} />
                </Button>
              </Hint>
            </div>
          </div>
          <AnimatePresence mode="wait" initial={false}>
            {preview ? (
              <motion.div key="shown" initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={reduce ? undefined : { opacity: 0 }} transition={{ duration: 0.18 }} className="border-t">
                <p className="truncate px-4 py-2 text-sm font-medium" data-testid="preview-subject">{preview.subject || t({ id: "campaigns.no_subject_yet", message: "(no subject yet)" })}</p>
                <iframe title={t({ id: "campaigns.preview", message: "Preview" })} sandbox="" srcDoc={preview.html} className="h-[560px] w-full border-t bg-white" />
              </motion.div>
            ) : (
              <motion.p key="empty" initial={false} animate={{ opacity: 1 }} className="border-t px-4 py-8 text-center text-sm text-muted-foreground">
                {t({ id: "campaigns.preview_empty", message: "Choose who to preview as, then show the preview: variables are filled with their details." })}
              </motion.p>
            )}
          </AnimatePresence>
        </div>
      </aside>
    </form>
  );
}
