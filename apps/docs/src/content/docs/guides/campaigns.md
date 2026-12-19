---
title: Campaigns
description: Writing a campaign to your lists, with variables, language versions and templates, who it reaches, sending it a few at a time through the delivery service, its progress and replies, and the settings admins choose (postal address, pace).
---

A **campaign** is one email, written once and sent to one or more [lists](/docs/guides/lists/). A newsletter issue, a release announcement and an invitation are all campaigns. They go out through your [campaign delivery service](/docs/guides/sending/), never through Cloudflare, a few at a time, and replies come back to a mailbox you choose.

**Campaigns** is in the sidebar's Campaigns group, between Lists and Settings, for admins and people with the **Lists and campaigns** right.

## Writing a campaign

**New campaign** asks for a name (for your team only: subscribers never see it) and what to start from: a blank page, or one of the ready templates (**Newsletter issue**, **Announcement**, **Invitation**). The editor opens next. A draft has:

- **Subject** and **Preview text** (the line most inboxes show after the subject).
- **Message**, written in the same editor as mail, plus **Heading 1**, **Heading 2** and **Heading 3** at the start of its toolbar for titles and sections, and an optional **Button** (its text and link) after it. Headings are sent with their sizes written into the email (28, 22 and 18 pixels), so every mail app shows them alike; a heading pasted from elsewhere that's smaller than a heading 3 becomes one. In the plain-text version, each heading is a line of its own.
- **Header image**: optional, an image shown above the message, full width. **Choose an image** picks a PNG, JPEG, GIF or WebP file of up to 2 MB from your computer; it's saved at once and shown in the editor, with **Replace** and **Remove**. GentleMail keeps it in its own storage (the R2 bucket) and serves it at a public address (`/campaign-image/…`), since people read your email without signing in to GentleMail; that address shows only the image. **Duplicate** gives the new draft its own copy. Once a campaign has started its image can't change, and it stays available even if the campaign is deleted later, so emails already delivered keep it.
- **Track opens**: off by default. See [Opens](#opens).
- **Lists**: one or more. The editor shows how many people that is (see [Who gets it](#who-gets-it)). **Only people where…** narrows it to people whose details match (see [Segments](#segments-only-people-where)).
- **From** is an active mailbox you can open. Choose **None** to decide later.
- **Replies go to**: a mailbox. There's no default, and only mailboxes you can open are offered. Replies land there, whatever address the campaign is sent from.
- **Pace**: leave it empty for the instance's default, or go slower (see [Pace](#pace)). Each of its two fields can stay empty on its own: that one is the default.

**Save** keeps the draft. Above the editor, **Before it can be sent** lists what's still missing: lists, a sender, the Reply-To mailbox, a subject and a message in every language, and the postal address (set by an admin). **Send…** says the same while something's missing: click it for the list, each item taking you to its field. It follows what's saved, so after a change, **Save**, then **Send…**.

**⋮ → Duplicate** makes a new draft with the same content, lists and settings, from any campaign, sent or not. **⋮ → Delete** removes a campaign that isn't going out.

### Languages

A campaign can be written in several languages: **+ Language** adds a version (French, English), each with its own subject, preview text, message and button. The **Default language** version goes to people without a language, or in one you didn't write. Each subscriber gets the version in their language. The footer is always in the subscriber's language.

## Variables

The subject, the message and the button can greet each person by name:

| Variable | What it is |
| --- | --- |
| `{{first_name}}` | First name |
| `{{last_name}}` | Last name |
| `{{email}}` | Email address |
| `{{company}}`… | A list's own [fields](/docs/guides/lists/#fields), by their variable name |

Give a default for people without the value: `{{first_name | "there"}}` writes "there" when someone has no first name. A variable nobody has, or one mistyped, is left out: nobody ever sees `{{…}}` in their email. Values are inserted as text, never as formatting.

Typing `{{` in the subject, the message or the button opens a short list of the variables where you're typing: type to narrow it, pick one, then give what people without it get (or leave it empty). It's written in for you, such as `{{first_name | "there"}}`. **Variable** in the message's toolbar, and the **{ }** button next to the other fields, open the same list. **Preview** shows the campaign as one of the people on the chosen lists (or as someone with no details, to see the defaults), with the version they'd get (its tab opens if it isn't the one you're on) and their footer. Variables work in the button's link too, after the address (`https://example.com/r/{{email}}`), each value encoded so it stays part of the link.

## Who gets it

The people **subscribed** on any of the chosen lists, **each once** even when they're on several. Never:

- people waiting for confirmation, or who unsubscribed (from that list: if they're still subscribed to another chosen list, they get it from that one),
- addresses that bounced, on any list,
- addresses on the do-not-send list.

The editor counts them as you choose the lists ("1,240 people").

### Segments: only people where…

Under the lists, **Only people where…** narrows a campaign to the people whose details match, such as "Gender is female" or "Plan is one of pro, team". It starts as **Everyone on these lists**; **+ Condition** adds a row, and the × removes it. A campaign has up to 10 conditions, and someone gets it only if they match **all** of them.

Each condition is a field, a comparison and a value:

| Field | Comparisons |
|---|---|
| A text field of the chosen lists | is, isn't, is one of (values separated by commas), contains, is empty, isn't empty |
| A number field | is, is more than, is less than, is empty, isn't empty |
| A date field | is before, is after, is empty, isn't empty |
| **Language** | is, isn't |
| **Email** | is, isn't, is one of, contains (`billing@`), ends with, doesn't end with (`@example.com`) |

Text is compared without regard to case or spaces at the ends: "Female", "female " and "FEMALE" all match "is female". Someone without a value doesn't match "is", and does match "isn't". The fields offered are those of the lists chosen; set them on each subscriber by hand, by [CSV import](/docs/guides/lists/) or through the [API](/docs/api/lists/).

The count follows the conditions as you change them: "430 people, of 1,240 on these lists". **Preview as** offers only people who match. When nobody matches, **Before it can be sent** says so. A condition left without a value (or with one that doesn't fit, such as letters for a number) stops the campaign from being sent until you finish or remove it: ignoring it would send to more people than you meant.

- Who gets it is decided **when sending starts**: someone whose details change afterwards isn't added or removed.
- A condition on a field none of the chosen lists has any more (a list taken off, a field deleted) is shown struck through, and the campaign can't be sent until you remove it or choose a list that has the field again: leaving it out would send to more people than you meant.
- **Duplicate** copies the conditions with the rest. Once a campaign has started, its conditions show read-only.

## The footer

Every campaign ends with a footer, in the subscriber's language: "You're receiving this because you subscribed to *list*", the sender's name and your **postal address**, and an **Unsubscribe** link. Admins set the postal address in **Campaigns → Settings → Sending**; no campaign can be sent without it (US law, among others, asks for it on commercial email).

## Settings (admins)

**Campaigns → Settings → Sending** (`/campaigns/settings/sending`) holds:

- **Postal address**, shown in every footer.
- **Default language**: the language a new campaign is written in first.
- **Pace**: the **default batch** and **default wait** (50 people every 15 minutes unless you change it), and the limits no campaign may pass: the **largest batch** (100 at most) and the **shortest wait** (1 minute at least).

### Pace

Campaigns use the configured batch size and interval. The delivery service can request a delay by returning HTTP 429.

## Sending

**Send…** (once **Before it can be sent** is empty) opens three steps:

1. **Test**: send the campaign to yourself or up to five addresses, through the delivery service, with "[Test]" before the subject and the default version. A test has no unsubscribe link in its headers, so mail apps don't offer to unsubscribe from it. Optional.
2. **When**: now, or a date and time.
3. **Send**: how many people, the pace, and around when the last ones get it. **Send to 1,240 people** (or **Schedule**) starts it.

From then on the campaign can't be edited. Each email is sent through the delivery service, never through Cloudflare, with:

- the person's version, their details in the variables, and the footer;
- a `List-Unsubscribe` header with one-click unsubscribe (`List-Unsubscribe-Post`), which Gmail and Yahoo ask of bulk senders;
- its own `Message-ID`, and a Reply-To that is the reply mailbox's address tagged with the campaign's number: `hello+c42@example.com` (see [Replies](#replies)).

Everyone who was on the lists when it started is in line. Someone who unsubscribes, bounces or is put on the do-not-send list before their turn is skipped. Nobody gets the same campaign twice: if sending is interrupted between handing an email to the delivery service and recording it, that person is counted as **Not sure it went** and never sent it again.

**Pause** stops after the batch going out; **Resume** carries on. A scheduled campaign paused before its time goes back to waiting for that time when resumed. If a campaign's next batch is more than 10 minutes late (after an outage, for example), GentleMail starts it again by itself within 5 minutes. **⋮ → Cancel sending…** (confirmed) stops it for good: those still waiting don't get it. A campaign also pauses by itself when it can't go on (the delivery service is unavailable, the sender is no longer verified, the postal address or the `SETTINGS_KEY` secret is missing), and says why above its progress; **Resume** once it's fixed.

### Progress

A campaign that has started shows how many were sent out of how many, and what didn't go: **Waiting**, **Failed** (the delivery service refused the address), **Skipped**, **Not sure it went**, the people who **unsubscribed since** it started, **Replies**, and, for a campaign that tracks them, **Opened** with the share of those sent (see [Opens](#opens)). With several languages, how far each version is. While sending: when the next batch goes and around when the last ones will.

## Opens

**Track opens**, in the editor, is off unless you turn it on, for each campaign. With it on:

- each email loads its header image from an address of its own (`/o/…`) instead of the shared one. A campaign without a header image gets an invisible 1×1 image at the end of the email instead;
- the first time that address loads, GentleMail records that this person opened the email, and counts later loads;
- the campaign's page shows **Opened**: how many people, and the share of those it was sent to (counting those it's not sure went, as opens are).

The address is signed (like unsubscribe links), so it can't be guessed or changed into someone else's. It also names the image the email was sent with, so emails keep it even after the campaign is deleted. A wrong address gets the invisible 1×1 image, records nothing, and never says anything about a campaign or a person. No cookie is read or set.

**Opens are approximate**, and the campaign page says so:

- **Apple Mail** (Mail Privacy Protection) loads every image when the email arrives, read or not: those count as opened.
- **Gmail** loads images once, through its own server, and keeps them: the first open counts, later ones don't.
- **Many apps block images** until the reader allows them: people who read the email that way aren't counted.

So take the number as a trend between campaigns, not as who read it. Replies and unsubscribes are firmer signals. People on a list whose campaigns track opens should be told: say it on your subscribe form or in your privacy policy.

## Replies

Replies go to the campaign's Reply-To mailbox, through its tagged address (`hello+c42@example.com`). GentleMail delivers that address to the mailbox `hello@example.com` (unless a mailbox has that very address). Email Routing must send it to the Worker: a **catch-all** rule for the domain does, or a rule for each tagged address.

A reply from someone the campaign was sent to (or one answering its email) is marked in the mailbox: **Reply to December newsletter** in the list, and who wrote it in the conversation. The campaign counts its replies and lists the latest ones, linking to them for people who can open that mailbox. Automatic replies (out of office, `Auto-Submitted`) are marked but not counted, and spam isn't matched. Someone else answering a copy that was forwarded to them is marked with the campaign but not counted, and not taken for the subscriber. A reply mailbox whose address has a `+` (`team+news@example.com`) works too: its replies come to `team+news+c42@example.com`.

Webhooks can send **`campaign.replied`** for each reply that isn't automatic:

```json
{
  "event": "campaign.replied",
  "data": {
    "campaign": { "id": "…", "name": "December newsletter" },
    "subscriber": { "id": "…", "email": "anna@example.com", "first_name": "Anna", "last_name": null },
    "message": { "id": "…", "mailbox": { "id": "…", "address": "hello@example.com" } }
  }
}
```
