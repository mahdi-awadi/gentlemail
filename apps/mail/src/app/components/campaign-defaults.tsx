import { saveCampaignSettingsAction } from "@/app/actions/campaigns";
import { ActionForm } from "@/app/components/action-form";
import { FormSelect, type Option } from "@/app/components/form-select";
import { Field, Section } from "@/app/components/section";
import { Input } from "@/app/components/ui/input";
import { Textarea } from "@/app/components/ui/textarea";
import { t } from "@lingui/core/macro";

export type CampaignDefaults = {
  postalAddress: string;
  language: string;
  batchSize: number;
  intervalMinutes: number;
  maxBatch: number;
  minInterval: number;
};

/**
 * On Campaigns → Settings (admins): what every campaign carries and how fast campaigns may go. The postal address is
 * in every footer, and needed before the first campaign. Props only, for stories.
 */
export function CampaignDefaultsSection({ value, languages }: { value: CampaignDefaults; languages: Option[] }) {
  return (
    <Section
      id="campaigns"
      title={t({ id: "campaign_settings.defaults_title", message: "Campaigns" })}
      description={t({ id: "campaign_settings.defaults_description", message: "What every campaign carries, and how fast campaigns may go out. People writing campaigns can go slower, never faster." })}
    >
      <ActionForm action={saveCampaignSettingsAction} submitLabel={t({ id: "campaign_settings.save", message: "Save" })}>
        <Field
          label={t({ id: "campaign_settings.postal_address", message: "Postal address" })}
          hint={t({ id: "campaign_settings.postal_address_hint", message: "Shown in the footer of every campaign, as the law asks of commercial email in many countries. Needed before the first campaign is sent." })}
        >
          <Textarea name="postal_address" defaultValue={value.postalAddress} rows={3} maxLength={500} placeholder={t({ id: "campaign_settings.postal_address_placeholder", message: "Example Ltd, 1 Main Street, 75001 Paris, France" })} />
        </Field>
        <Field label={t({ id: "campaign_settings.language", message: "Default language" })} hint={t({ id: "campaign_settings.language_hint", message: "The language a new campaign is written in first." })}>
          <FormSelect name="language" options={languages} defaultValue={value.language} aria-label={t({ id: "campaign_settings.language", message: "Default language" })} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t({ id: "campaign_settings.batch_size", message: "Default batch" })} hint={t({ id: "campaign_settings.batch_size_hint", message: "People per batch, unless a campaign says fewer." })}>
            <Input name="batch_size" type="number" min={1} max={100} required defaultValue={value.batchSize} />
          </Field>
          <Field label={t({ id: "campaign_settings.interval", message: "Default wait" })} hint={t({ id: "campaign_settings.interval_hint", message: "Minutes between batches, unless a campaign says more." })}>
            <Input name="interval_minutes" type="number" min={1} required defaultValue={value.intervalMinutes} />
          </Field>
          <Field label={t({ id: "campaign_settings.max_batch", message: "Largest batch" })} hint={t({ id: "campaign_settings.max_batch_hint", message: "No campaign sends more at once. 100 at most." })}>
            <Input name="max_batch" type="number" min={1} max={100} required defaultValue={value.maxBatch} />
          </Field>
          <Field label={t({ id: "campaign_settings.min_interval", message: "Shortest wait" })} hint={t({ id: "campaign_settings.min_interval_hint", message: "No campaign waits less between batches. 1 minute at least." })}>
            <Input name="min_interval" type="number" min={1} required defaultValue={value.minInterval} />
          </Field>
        </div>
        <p className="text-xs text-muted-foreground">
          {t({ id: "campaign_settings.delivery_limits", message: "The delivery service can also limit the sending rate." })}
        </p>
      </ActionForm>
    </Section>
  );
}
