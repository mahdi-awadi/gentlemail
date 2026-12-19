---
title: Lists
description: Lists people subscribe to, such as a newsletter or product updates, and who is on them. Who can manage them, adding people, unsubscribing and erasing.
---

A list is something people subscribe to: a monthly newsletter, product updates, an event's announcements. Each list shows how many people are on it and who they are. Campaigns, the emails you send to one or more lists, come in a later version.

Lists belong to the whole GentleMail, not to a mailbox.

## Who can open them

**Lists** is in the sidebar's **Campaigns** group for admins, and for people an admin gave the **Lists and campaigns** right: in **Admin**, edit the person and tick it. They see every list and its subscribers' details, so give it only to the people who run your newsletters. Everyone else gets "Access restricted".

## Creating a list

**Lists → New list**, with:

- **Name**: people see it on the subscribe page and in the footer of every campaign.
- **Description**: what subscribers get, and how often.
- **Ask people who subscribe on the page to confirm by email**: off by default, so people who subscribe on the list's public page are subscribed at once. Turn it on to have them confirm from a link in an email first (they appear on the list once they have): it keeps typos, bots and addresses typed by someone else off the list. People you add yourself (or through the API) are never asked.

On a list's page, **⋮ → Settings** changes these later. Admins also choose the list's **Sender** there: the verified address its confirmation emails come from (see [Subscribe pages](/docs/guides/subscribe-pages/)).

## Subscribers

At the top of a list's page, **Add subscriber** and **⋮** for the rest: import, export and settings. On a phone, **Add subscriber** takes the whole width. Below, the page shows how many people are **Subscribed**, **Waiting for confirmation**, **Unsubscribed** and **Bounced**, then the people themselves, newest first, 50 to a page. Below them, the page numbers: the first and the last, the page you're on with the one before and after it, and **…** for those in between; the arrows go to the previous and next page. Search by email or name, or show one status: both start again from the first page. **Bounced** people are those whose address bounced for good or who marked a campaign as spam. Admins can add these addresses to the [do-not-send list](/docs/guides/sending/#the-do-not-send-list) for every list.

Each person has an email, a first and last name, a **language** and the list's **fields**. Their language decides which version of a campaign they get: a campaign written in French and English sends the French one to people whose language is French, and its default version to people with no language or another one.

### Adding someone

**Add subscriber**, then tick **This person agreed to receive this list**. Only add people who did, for example by signing up in your product: mailing people who never agreed gets your domain filtered as spam, and is against the rules of every sending service. Added this way, they're subscribed at once, with no confirmation email.

Adding someone who is already on the list updates their details. What you leave empty keeps what's known about them: their name, language and fields are shared by every list they're on.

### Unsubscribing

**Unsubscribe** takes someone off the list. They stay in it, marked **Unsubscribed** with the date, so they're never added back by mistake:

- Adding them again by hand (or [through the API](/docs/api/lists/), or an import) updates their details but **doesn't subscribe them again**.
- Only they can come back, by subscribing again themselves on the [subscribe page](/docs/guides/subscribe-pages/) and confirming by email.

Leaving one list doesn't take them off the others.

### Erasing

For someone who asked you to delete their data: **Erase**, then type their address. They're removed from every list, with everything known about them. Only a fingerprint of the address is kept (a hash), so an import or the API can't add them again. The address can't be read back from it, but someone with a copy of your database who already knows an address could check whether it was erased. They can still subscribe again themselves.

## From your product

An API key with the **Lists** permission adds the people who sign up to your product, keeps their details up to date and unsubscribes them, and [webhooks](/docs/webhooks/) tell your product when someone joins or leaves. See [Lists and subscribers](/docs/api/lists/).

## Fields

Every subscriber has `{{email}}`, `{{first_name}}` and `{{last_name}}`. **Fields** adds what else you keep about them on a list, such as a company or a plan. Each field has a name, a variable (made from the name: `Company size` becomes `{{company_size}}`) and a type: text, number or date. A number is written plainly, with a point or a comma before its decimals (`12`, `3.5` or `3,5`), never with a thousands separator, and with at most 15 digits (keep longer IDs and phone numbers in a text field); a date is a day that exists, such as `2026-12-31`. Campaigns will use them as variables.

Removing a field keeps the values people already have, in case you add it back. A field's values belong to the person, not the list: two lists with the same variable share its value. If they gave it different types, a value of the other type shows as text and stays as it is unless you change it.

## Deleting a list

At the bottom of a list's page, in red: type its name to confirm. The list and who is on it are removed. People who aren't on any other list are removed too. No `subscriber.unsubscribed` webhook is sent for them, and [API keys](/docs/api/lists/) lose their access to the list: a key that had only this one can't reach any list until you give it another.

## Importing a CSV

Open a list, then **⋮ → Import CSV**. The import happens in a dialog, in three steps. **File**: choose or drop a UTF-8 file (with a header row) and its separator, comma or semicolon. **Columns**: say what each column is: email, first name, last name, language (`en` or `fr`, including forms such as `EN`, `Fr` and `en-US`) and the list's existing fields. Ignore any other columns. Each destination can be mapped once; email is required. Files may have up to 10,000 people, 100 columns and 5 MiB. Quoted cells may contain separators, line breaks and escaped quotes. If the file can't be read, the message says which row to fix.

**Preview import** checks the rows without saving anything and moves to **Review and import**. It shows new subscriptions, details to update, people staying off the list and skipped rows with reasons. If an address appears more than once, the last valid row wins. Download the row results to inspect every row; the screen shows the first 100.

Confirm that these people agreed to receive this list, then **Import**. They are subscribed immediately, without a confirmation email. People who unsubscribed or bounced keep that status, while their details update. Erased addresses are skipped. Unmapped fields stay unchanged; a mapped empty cell clears that value. Subscriber details are shared across lists, so updating a name or language changes it everywhere.

The import runs in batches, with progress and actual results. The dialog can't be closed while a batch is being saved. If a batch fails, retry the remaining rows. Closing the dialog or refreshing the page loses local progress; uploading the file again updates existing memberships without subscribing people twice. Status and erasure are checked again during import, so results can differ from the preview. If the list’s fields change, go back to **Columns**, update the mapping and preview again. Completed batches stay saved; the new preview may update those people again. New subscriptions emit `subscriber.subscribed` webhooks; updating someone already subscribed doesn't emit another subscription event.

![CSV import preview on a computer, before importing subscribers.](/docs/screenshots/lists-csv-desktop.png)

![The same import preview on a phone.](/docs/screenshots/lists-csv-phone.png)

## Exporting a CSV

**⋮ → Export CSV**, at the top of a list's page, downloads the entire list as a CSV, including subscribed, pending, unsubscribed and bounced people. It includes names, language, declared custom fields, status, source and membership dates. Search and status filters do not limit the export. Only people with access to lists can download it.

Text that spreadsheet programs might treat as a formula is escaped in CSV downloads. GentleMail recognizes its own exports and reverses that escaping on re-import, including original leading apostrophes. Keep the export’s `_gentlemail_csv` column if you edit it before importing; on rows you add, leave that cell empty and they're read as typed. Ordinary CSV uploads retain their apostrophes unchanged. Imported status columns are ignored: importing an export cannot restore someone who unsubscribed.
