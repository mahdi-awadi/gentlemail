import { deleteMailbox, setMailboxMembers, updateMailbox } from "@/app/actions/admin";
import { ActionForm, ConfirmAction } from "@/app/components/action-form";
import { CheckList } from "@/app/components/check-list";
import { PageTabs } from "@/app/components/page-tabs";
import { Field, Section } from "@/app/components/section";
import { SignatureFields } from "@/app/components/signature-fields";
import { Button } from "@/app/components/ui/button";
import { Input } from "@/app/components/ui/input";
import { Switch } from "@/app/components/ui/switch";
import { t } from "@lingui/core/macro";

export type AdminMailboxTab = "details" | "signature" | "access";

export function AdminMailboxTabs({ id, tab, members }: { id: string; tab: AdminMailboxTab; /** People given access, admins aside. */ members: number }) {
  const base = `/admin/mailboxes/${id}`;
  return (
    <PageTabs
      className="mb-6"
      label={t({ id: "admin.mailbox_sections", message: "Mailbox sections" })}
      tabs={[
        { href: base, label: t({ id: "admin.details", message: "Details" }), active: tab === "details" },
        { href: `${base}/signature`, label: t({ id: "admin.signature", message: "Signature" }), active: tab === "signature" },
        { href: `${base}/access`, label: t({ id: "admin.access", message: "Access" }), count: members, active: tab === "access" },
      ]}
    />
  );
}

/** Name, on or off, and, apart at the end, deleting it. */
export function MailboxDetailsView({
  id,
  address,
  name,
  active,
}: {
  id: string;
  address: string;
  name: string;
  active: boolean;
}) {
  return (
    <div className="grid gap-6">
      <Section raised title={t({ id: "admin.details", message: "Details" })}>
        <ActionForm action={updateMailbox} submitLabel={t({ id: "admin.save_details", message: "Save details" })}>
          <input type="hidden" name="id" value={id} />
          <Field label={t({ id: "admin.sender_name", message: "Sender name" })}>
            <Input name="display_name" defaultValue={name} required />
          </Field>
          <label className="flex items-center gap-3 text-sm">
            <Switch name="active" defaultChecked={active} />
            <span>
              <span className="font-medium">{t({ id: "admin.active", message: "Active" })}</span>
              <span className="block text-muted-foreground">{t({ id: "admin.when_off_mail_rejected", message: "When off, mail to it is rejected and it can't send." })}</span>
            </span>
          </label>
        </ActionForm>
      </Section>

      <Section
        raised
        title={t({ id: "admin.delete_mailbox", message: "Delete mailbox" })}
        tone="danger"
        description={t({ id: "admin.permanently_deletes_mailbox_all", message: "Permanently deletes the mailbox with all its messages and attachments. This can't be undone." })}
      >
        <ConfirmAction
          trigger={<Button variant="destructive">{t({ id: "admin.delete_address", message: `Delete ${address}` })}</Button>}
          title={t({ id: "admin.delete_title", message: `Delete ${address} forever?` })}
          description={t({ id: "admin.every_message_attachment_deleted", message: "Every message and attachment in it is deleted. Mail sent to the address afterwards is rejected." })}
          confirmLabel={t({ id: "admin.delete_forever", message: "Delete forever" })}
          action={deleteMailbox}
          args={[id]}
          confirmText={address}
        />
      </Section>
    </div>
  );
}

export function MailboxSignatureView({ id, look }: { id: string; look: React.ComponentProps<typeof SignatureFields>["look"] }) {
  return (
    <Section raised title={t({ id: "admin.signature", message: "Signature" })}>
      <ActionForm action={updateMailbox} submitLabel={t({ id: "admin.save_signature", message: "Save signature" })}>
        <input type="hidden" name="id" value={id} />
        {/* Leaves the name and on/off, which aren't on this tab, as they are. */}
        <input type="hidden" name="part" value="signature" />
        <SignatureFields look={look} />
      </ActionForm>
    </Section>
  );
}

export type MailboxUser = { id: string; name: string; email: string; role: string; member: number };

export function MailboxAccessView({ id, users }: { id: string; users: MailboxUser[] }) {
  return (
    <Section raised title={t({ id: "admin.who_can_use_mailbox", message: "Who can use this mailbox" })} description={t({ id: "admin.admins_always_have_access", message: "Admins always have access." })}>
      <ActionForm action={setMailboxMembers} submitLabel={t({ id: "admin.save_access", message: "Save access" })}>
        <input type="hidden" name="id" value={id} />
        <CheckList
          name="members"
          items={users.map((u) => ({
            value: u.id,
            label: u.name,
            sub: u.role === "admin" ? t({ id: "admin.email_admin", message: `${u.email}, admin` }) : u.email,
            locked: u.role === "admin",
          }))}
          checked={new Set(users.filter((u) => u.member).map((u) => u.id))}
          empty={t({ id: "admin.no_users_yet", message: "No users yet." })}
        />
      </ActionForm>
    </Section>
  );
}
