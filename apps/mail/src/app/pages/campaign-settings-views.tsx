import { Plus, Search, Trash2 } from "lucide-react";
import { blockAddressAction, unblockAddressAction } from "@/app/actions/senders";
import { ConfirmAction, FormDialog } from "@/app/components/action-form";
import { BottomBar, TabHeading, tableCard } from "@/app/components/bottom-bar";
import { EmptyState, NoBlockedArt } from "@/app/components/empty-state";
import { Pager } from "@/app/components/pager";
import { Field } from "@/app/components/section";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/components/ui/table";
import { Hint } from "@/app/components/ui/tooltip";
import type { DoNotSendReason } from "@/lib/do-not-send";
import { formatDate } from "@/lib/util";
import { cn } from "@/lib/utils";
import { t } from "@lingui/core/macro";

export type BlockedRow = { email: string; reason: DoNotSendReason; detail: string; created_at: number };

export type DoNotSendViewProps = {
  rows: BlockedRow[];
  /** How many match the search, over every page. */
  total: number;
  q: string;
  page: number;
  pages: number;
};

const reasonLabel = (r: DoNotSendReason) =>
  ({
    bounce: t({ id: "do_not_send.reason_bounce", message: "Bounced" }),
    complaint: t({ id: "do_not_send.reason_complaint", message: "Complained" }),
    manual: t({ id: "do_not_send.reason_manual", message: "Added by hand" }),
  })[r];

function AddAddressDialog() {
  return (
    <FormDialog
      trigger={
        <Button>
          <Plus /> {t({ id: "do_not_send.new", message: "Add address" })}
        </Button>
      }
      title={t({ id: "do_not_send.new", message: "Add address" })}
      description={t({ id: "do_not_send.new_hint", message: "No campaign or confirmation email is sent to it, on any list." })}
      action={blockAddressAction}
      submitLabel={t({ id: "do_not_send.add", message: "Add to the list" })}
    >
      <Field label={t({ id: "do_not_send.email", message: "Email address" })}>
        <Input name="email" type="email" required autoFocus autoComplete="off" spellCheck={false} placeholder={t({ id: "do_not_send.email_placeholder", message: "someone@example.com" })} />
      </Field>
      <Field label={t({ id: "do_not_send.note", message: "Note" })} hint={t({ id: "do_not_send.note_hint", message: "Optional: why, for the other admins." })}>
        <Input name="detail" maxLength={500} />
      </Field>
    </FormDialog>
  );
}

/** Campaigns → Settings → Do not send: addresses nothing is sent to, searched and a page at a time. */
export function DoNotSendView({ rows, total, q, page, pages }: DoNotSendViewProps) {
  const href = (n: number) => `/campaigns/settings/do-not-send?${new URLSearchParams({ ...(q && { q }), page: String(n) })}`;
  return (
    <>
      <div id="do-not-send" className="min-w-0 scroll-mt-4">
        <TabHeading
          title={t({ id: "do_not_send.title", message: "Do not send" })}
          description={t({
            id: "do_not_send.description",
            message: "Addresses nothing is sent to, on any list: they bounced for good, complained, or an admin added them. Everything that sends skips them.",
          })}
          action={<AddAddressDialog />}
        />
        {(total > 0 || q) && (
          <form method="get" action="/campaigns/settings/do-not-send#do-not-send" role="search" className="relative mb-4 w-full sm:w-96">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              name="q"
              type="search"
              defaultValue={q}
              className="pl-9"
              aria-label={t({ id: "do_not_send.search", message: "Search addresses" })}
              placeholder={t({ id: "do_not_send.search_placeholder", message: "Search by address" })}
            />
          </form>
        )}
        {rows.length === 0 ? (
          q ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t({ id: "do_not_send.no_match", message: "No address matches this search." })}</p>
          ) : (
            <EmptyState
              art={<NoBlockedArt />}
              title={t({ id: "do_not_send.empty_title", message: "Nobody is on the list." })}
              hint={t({ id: "do_not_send.empty_hint", message: "Use Add address to block a recipient." })}
            />
          )
        ) : (
          <div className={tableCard}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t({ id: "do_not_send.address", message: "Address" })}</TableHead>
                  <TableHead>{t({ id: "do_not_send.reason", message: "Reason" })}</TableHead>
                  <TableHead>{t({ id: "do_not_send.when", message: "When" })}</TableHead>
                  <TableHead>{t({ id: "do_not_send.detail", message: "Detail" })}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.email}>
                    <TableCell className="font-medium">{r.email}</TableCell>
                    <TableCell className={cn(r.reason !== "manual" && "text-destructive")}>{reasonLabel(r.reason)}</TableCell>
                    <TableCell className="text-muted-foreground tabular-nums">{formatDate(r.created_at, true)}</TableCell>
                    <TableCell className="max-w-80 min-w-48 truncate text-xs text-muted-foreground">{r.detail}</TableCell>
                    <TableCell className="text-right">
                      <Hint label={t({ id: "do_not_send.remove", message: "Remove from the list" })}>
                        <span className="inline-flex">
                          <ConfirmAction
                            trigger={
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                aria-label={t({ id: "do_not_send.remove_address", message: `Remove ${r.email}` })}
                              >
                                <Trash2 />
                              </Button>
                            }
                            title={t({ id: "do_not_send.remove_title", message: `Send to ${r.email} again?` })}
                            description={t({
                              id: "do_not_send.remove_body",
                              message: "Campaigns and confirmation emails can reach it again. It stays bounced on the lists it was on: the person subscribes again to get back on one.",
                            })}
                            confirmLabel={t({ id: "do_not_send.remove", message: "Remove from the list" })}
                            action={unblockAddressAction}
                            args={[r.email]}
                          />
                        </span>
                      </Hint>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <Pager page={page} pages={pages} href={href} section="do-not-send" className="mt-4" />
      </div>
      <BottomBar className="*:w-full">
        <AddAddressDialog />
      </BottomBar>
    </>
  );
}
