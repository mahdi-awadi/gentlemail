# Changelog

Everything that changed in GentleMail, newest first. This file is the record of what was done and when: if it matters to someone running, upgrading or building on GentleMail, it's here.

**How it's kept**
- Every pull request adds its lines under **Unreleased**, in the same pull request.
- Work is merged into `dev`; `main` holds releases only. A release starts with a version pull request into `dev`: it turns **Unreleased** into a version and a date and sets the same version in `apps/mail/package.json`. A promotion pull request then brings `dev` into `main`; its merge commit is tagged `vX.Y.Z` with a GitHub release holding that section. Versions follow [Semantic Versioning](https://semver.org): while GentleMail is 0.x, a new minor version (0.3.0) can contain anything; a patch (0.2.1) only fixes.
- Sections: **Added**, **Changed**, **Fixed**, **Security**, **Removed**. A release with a database migration or anything to do by hand also gets **Upgrading**.
- Lines describe the effect for the people using the app, not the code. Link the pull request.

## Unreleased

### Added
- Optional Cloudflare Pages hosting through a MAIL service binding to the existing Worker. Deployment links now select this fork’s work branch.
- Domain admins manage mailboxes and their members within one domain. New users can sign in with a new mailbox address or receive a random password at a separate login email. Users can change passwords under Security.
- Optional Google sign-in for existing accounts with matching verified email addresses. Two-step verification still applies.

### Removed
- Removed Amazon SES, AWS credentials, delivery routing and SNS reporting. Mailboxes and confirmations use Cloudflare. Campaigns require a separate delivery service.

### Upgrading
- Apply D1 migrations 0024 and 0025. Back up D1 first. Migration 0025 removes stored SES credentials and resets sender availability. Revoke old AWS keys and remove unused SNS subscriptions separately. Keep SETTINGS_KEY for signed links. See the deployment and sending guides for optional Google and campaign setup.

## 0.13.0 (2026-12-18)

### Added
- A mailbox can send through your Amazon SES account instead of Cloudflare, in **Admin → Mailboxes → Manage → Sending**: the webmail, the API and assistants alike. Mail still comes in through Cloudflare, on the same domain. When SES can't send, Cloudflare does, and admins see how many messages and why; a message SES refuses, or to an address on the do-not-send list, isn't sent. An open email shows the way each sent message took, **Amazon SES** or **Cloudflare** (dashed when SES couldn't send); lists do too, except for mail Cloudflare sends as usual; **Message details** show the way and, to admins, the reason, and the API's answer has `sent_via`. See [Send a mailbox's mail through SES](https://gentlemail.dev/docs/guides/sending/#send-a-mailboxs-mail-through-ses). ([#102](https://github.com/Softwaiz/gentlemail/pull/102))
- **New mailbox** has two steps, the mailbox then how it sends, and creates everything at the end. Choosing Amazon SES makes the address a sender; once created, **Set up DNS records** goes straight to the records its domain still needs. Until they're found Cloudflare sends, then SES takes over by itself. **Admin → Mailboxes** shows the way each mailbox sends, and deleting a mailbox can remove its sender from SES too. ([#102](https://github.com/Softwaiz/gentlemail/pull/102))

### Changed
- Adding a sender on a domain that was already in SES keeps that domain's own MAIL FROM. ([#102](https://github.com/Softwaiz/gentlemail/pull/102))
- A mailbox's settings are in tabs, each with its own address: **Details**, **Signature**, **Access** and **Sending** for admins in **Admin → Mailboxes → Manage**, and **Name and signature**, **Blocked senders** and **Trusted senders** in **Mailbox settings**. On a phone the tabs scroll sideways. ([#102](https://github.com/Softwaiz/gentlemail/pull/102))
- A sender made because a mailbox sends through SES is offered in campaigns only to people who can open that mailbox. Adding the address under **Campaigns → Settings → Senders** opens it to everyone with the Campaigns right. ([#102](https://github.com/Softwaiz/gentlemail/pull/102))
- **Check again** on a domain that's no longer in your SES account adds it there again and shows its new DNS records. Connecting SES with another account or region sets bounce reports up there too and checks every sender's domain again; campaigns and lists asking for confirmation wait while their bounce reports are missing. Bounces and complaints from the old account count for 14 days more, as they do after **Disconnect**. ([#102](https://github.com/Softwaiz/gentlemail/pull/102))
- The last sender on a domain can't be removed while a mailbox sends through SES with that domain. ([#102](https://github.com/Softwaiz/gentlemail/pull/102))

### Upgrading
- Migrations `0022_mailbox_route.sql` (each mailbox's route, and the way each sent message took) and `0023_mailbox_senders.sql` (senders made for a mailbox). With the Deploy button's setup they're applied on the push; otherwise run `npx wrangler d1 migrations apply DB --remote` right after deploying. Run it before sending anything: until then mail leaves, but shows an error and isn't kept in Sent. ([#102](https://github.com/Softwaiz/gentlemail/pull/102))

## 0.12.0 (2026-12-11)

### Added
- Notifications on phones and computers, even when the webmail is closed. Turn them on from **Notifications** in the menu under your name, once on each device: Chrome, Edge, Firefox, Opera and Safari, on Android, Windows, Mac and Linux, and on an iPhone or iPad from the webmail added to the Home Screen. Each mailbox has its own choice (every new message, only important ones, or nothing), where important means a sender or domain on your list, a word of your list in the subject, or a reply in a conversation the mailbox wrote in. Quiet hours hold back everything but important mail, a conversation can be muted (**Mute**, above it), and the preview can be turned off so nothing shows on a locked screen. Notifications are sent by your Worker with Web Push, encrypted for each device: no third-party service, nothing for an admin to set up. Spam never notifies. Admins are told only about the mailboxes they're a member of, unless they choose others, and logging out turns notifications off on that device. An admin resetting someone's password or two-step verification turns them off on all of that person's devices. See [Notifications](https://gentlemail.dev/docs/guides/notifications/). ([#62](https://github.com/Softwaiz/gentlemail/pull/62))
- The webmail can be installed as an app on a phone or computer. The number of unread messages shows in the browser tab and on the app's icon, and a mail list shows new mail as it comes, without reloading. ([#62](https://github.com/Softwaiz/gentlemail/pull/62))
- **Message details**, from the ⓘ on a message or **⋮ → Message details**: who sent it and to whom, whether SPF, DKIM and DMARC passed when Cloudflare received it (only Cloudflare's own result counts, never one the sender wrote), and all its headers. Only people who can open the mailbox can read them. See [Spam and blocking](https://gentlemail.dev/docs/guides/spam/#checking-where-a-message-came-from). ([#99](https://github.com/Softwaiz/gentlemail/pull/99))
- **Ctrl+Enter** (**⌘+Enter** on a Mac) sends the message you're writing. ([#99](https://github.com/Softwaiz/gentlemail/pull/99))
- A short burst of confetti when you make your first list and your first campaign. ([#99](https://github.com/Softwaiz/gentlemail/pull/99))

### Changed
- Buttons follow one rule across the whole webmail: the main action of a screen or dialog is raised lime (**Save**, **Add user**…), a second action is soft and tinted (**Cancel**, **Send a test**), a quiet one is only text that tints under the pointer. ([#100](https://github.com/Softwaiz/gentlemail/pull/100))
- The webmail has a new look, in light and dark, closer to the website: the new logo and Parkinsans titles; a grey frame with the inbox, the open email and its messages as cards on it; the list and the open email side by side, with selection, actions and folders that animate; drawings for empty folders; a new mailbox switcher and user menu; and a new sign-in, two-step, Security and AI-assistant access screens. Writing an email has a lighter window and formatting bar, a raised **Send** and a signature that fades when unticked. Notices have no outline, and code blocks are dark in both themes. ([#99](https://github.com/Softwaiz/gentlemail/pull/99))
- Times in an email are shown in your own time zone. ([#99](https://github.com/Softwaiz/gentlemail/pull/99))
- Admins set up two-step verification for themselves before they can require it for everyone, so they can't lock themselves out; **Admin → Users** shows **Set up yours** until they have. After setting it up from a link that sent you there, **Continue** appears only once the recovery codes are saved. See [Two-step verification](https://gentlemail.dev/docs/guides/two-step/#for-admins). ([#99](https://github.com/Softwaiz/gentlemail/pull/99))
- The README shows screenshots of the new look. ([#99](https://github.com/Softwaiz/gentlemail/pull/99))

### Fixed
- The **Softwaiz** link at the bottom of the docs opens the company's website instead of its GitHub page. ([#97](https://github.com/Softwaiz/gentlemail/pull/97))

### Upgrading
- Migration `0021_notifications.sql` (devices and notification settings). With the Deploy button's setup it's applied on the push; otherwise run `npx wrangler d1 migrations apply DB --remote` right after deploying. Until then, mail is received and conversations open as usual, but notifications can't be turned on. ([#62](https://github.com/Softwaiz/gentlemail/pull/62))

## 0.11.2 (2026-12-09)

### Changed
- The [docs](https://gentlemail.dev/docs/) have the website's light design: light only, the same header and footer, lime highlights for links and the current page, white cards for tables and tinted notes. ([#94](https://github.com/Softwaiz/gentlemail/pull/94))

## 0.11.1 (2026-12-07)

### Fixed
- The [webhooks](https://gentlemail.dev/docs/webhooks/) docs list the `campaign.replied` event among those a webhook can send, and say that, like subscriber events, it's sent whatever the webhook's mailbox. ([#91](https://github.com/Softwaiz/gentlemail/pull/91))

## 0.11.0 (2026-12-07)

### Added
- Segments: a campaign can go to only some of the people on its lists. Under the lists, **Only people where…** adds conditions on the lists' own fields (text, number or date), the person's language or their email address: is, isn't, is one of, contains, is empty, is more or less than, is before or after, ends with or doesn't (`@example.com`). Up to 10, all of which must match; text is compared without regard to case. The count follows them ("312 people, of 1,240 on these lists"), **Preview as** offers only people who match, and who gets it is decided when sending starts. A condition left without a value, or on a field the chosen lists don't have any more, stops the campaign from being sent until it's fixed or removed, so it never reaches more people than meant. **Duplicate** copies them. See [Campaigns](https://gentlemail.dev/docs/guides/campaigns/#segments-only-people-where). ([#86](https://github.com/Softwaiz/gentlemail/pull/86))
- Subscribe pages: every list has a public page (`/l/<list>`) where people subscribe themselves with their email, an optional name and the language their emails come in (their browser's, which they can change). It answers the same way whatever happened, so nobody learns whether an address was on the list, and it's protected by rate limits and, optionally, Cloudflare Turnstile. A list's page shows the link and a form to paste on your own site, each with **Copy**; that form posts to the same page and ends on a thank-you page. Pages are in English or French and follow the visitor's light or dark mode. See [Subscribe pages](https://gentlemail.dev/docs/guides/subscribe-pages/). ([#78](https://github.com/Softwaiz/gentlemail/pull/78))
- Confirmation by email, off by default for new lists (a switch in the list's settings): on a list that asks for it, someone who subscribes on the page is added only once they press **Confirm** on the page a link in an email opens (opening the link alone, as mail filters do, changes nothing; until then nothing about them is kept but the request). The email, in their language, never repeats what was typed on the form and is sent through Amazon SES from the list's sender (never Cloudflare). Admins choose that sender in the list's settings, among verified senders; until there is one, the page says the list isn't accepting subscriptions yet and the list's page says why. Someone who left, bounced or was erased comes back only by confirming, which also clears an erasure; an address that bounced or went on the do-not-send list since the email can't be confirmed. ([#78](https://github.com/Softwaiz/gentlemail/pull/78))
- Unsubscribe pages: the link in campaigns opens a page to leave the list, or every list from the same sender, at once and with no email, and to change the language emails come in. Mail apps' own unsubscribe button (one-click, RFC 8058) works too. Leaving is recorded with how they left and sends the `subscriber.unsubscribed` webhook; imports and the API still can't put them back. ([#78](https://github.com/Softwaiz/gentlemail/pull/78))
- Senders, the From addresses campaigns and confirmation emails come from, in **Campaigns → Settings → Senders** (admins only). **New sender** asks for the address and its name; GentleMail adds the domain to Amazon SES (DKIM) with a MAIL FROM on `bounce.<domain>`, and shows the DNS records to add, each with Copy. **Check again** asks SES whether they're found; **Send a test** sends you an email from a verified sender. A subdomain such as `news.example.com` is recommended. Nothing is sent from a sender that isn't verified. See [Sending campaigns](https://gentlemail.dev/docs/guides/sending/#senders). ([#77](https://github.com/Softwaiz/gentlemail/pull/77))
- Bounce and complaint reports: GentleMail sets up an SES configuration set that reports to an Amazon SNS topic, subscribed to the instance, and shows on the Amazon SES tab whether reports arrive. Every message is checked to be signed by SNS for this instance's own topic; anything else changes nothing. An address that bounces for good or complains is marked **bounced** on every list. ([#77](https://github.com/Softwaiz/gentlemail/pull/77))
- The do-not-send list, in **Campaigns → Settings → Do not send**: the addresses nothing is sent to, on any list (bounced, complained, or added by hand), with the reason, when and what SES said. Search it, add an address, remove one. ([#77](https://github.com/Softwaiz/gentlemail/pull/77))
- **Campaigns**, in the sidebar's Campaigns group between Lists and Settings: write an email once and send it to one or more lists. **New campaign** starts from a blank page or a ready template (newsletter issue, announcement, invitation); the editor has the subject, preview text, message (the mail editor), an optional button, an optional header image (a PNG, JPEG, GIF or WebP up to 2 MB, picked from your files with a preview, **Replace** and **Remove**; GentleMail keeps it and serves it to the people who open the email), the lists, the sender, the mailbox replies go to (chosen for each campaign, only among mailboxes you can open, no default) and the pace. Variables such as `{{first_name | "there"}}`, `{{email}}` and a list's own fields greet each person, with a default for people without the value; nobody ever sees `{{…}}`. A campaign can have a version per language, each person getting theirs. **Preview** shows it as one of the subscribers, footer included. The editor counts who it will reach ("1,240 people"): subscribed on any chosen list, each once, without bounced addresses or the do-not-send list. **Duplicate** turns any campaign into a new draft. Sending comes next. See [Campaigns](https://gentlemail.dev/docs/guides/campaigns/). ([#76](https://github.com/Softwaiz/gentlemail/pull/76))
- The campaign editor has **Heading 1**, **Heading 2** and **Heading 3**, so a campaign's titles and sections stand out. They're sent with their sizes written in, so mail apps show them alike. Mail written in the webmail has no headings. ([#76](https://github.com/Softwaiz/gentlemail/pull/76))
- **Campaigns → Settings → Sending** (`/campaigns/settings/sending`) has the postal address every campaign's footer shows (needed before the first one is sent), the default language of new campaigns, and the pace: a default (50 people every 15 minutes) and limits no campaign may pass (at most 100 a batch, at least a minute apart). ([#76](https://github.com/Softwaiz/gentlemail/pull/76))
- Sending campaigns: **Send…** goes a step at a time (a test to up to five addresses, now or a date and time, then a last look at who and how fast). Each campaign goes out through Amazon SES in batches at its pace, within SES's rate and daily quota (asked before every batch), every email with the footer, one-click unsubscribe headers and a Reply-To tagged with the campaign (`hello+c42@…`). Nobody gets a campaign twice, even if sending is interrupted. **Pause**, **Resume** and **⋮ → Cancel sending** at any time (a scheduled campaign resumed before its time waits for it again); a campaign whose next batch is late after an outage starts again by itself; a campaign pauses by itself, saying why, when SES or its sender stops being ready. Its page shows the progress: sent, waiting, failed, skipped, not sure it went, unsubscribed since, replies, by language, and when it should end. See [Campaigns](https://gentlemail.dev/docs/guides/campaigns/#sending). ([#79](https://github.com/Softwaiz/gentlemail/pull/79))
- Replies to a campaign land in its Reply-To mailbox marked **Reply to** *campaign* with who wrote it, are counted on the campaign (automatic replies aren't, nor someone else answering a forwarded copy), and webhooks can send `campaign.replied`. ([#79](https://github.com/Softwaiz/gentlemail/pull/79))
- CSV import and export for lists, in the **⋮** menu next to **Add subscriber** (with the list's settings): **Import CSV** opens a dialog that goes a step at a time: choose the file, map columns, preview additions, updates and skipped rows, confirm consent, then import up to 10,000 people in batches with progress and retry. Unsubscribed and bounced people stay off the list; erased addresses stay blocked. Download every subscriber with their status, or the import row results. Text a spreadsheet would run as a formula is escaped in downloads, and GentleMail's own exports import back unchanged. ([#68](https://github.com/Softwaiz/gentlemail/pull/68), [#71](https://github.com/Softwaiz/gentlemail/pull/71))
- Lists, the first part of newsletters and campaigns: something people subscribe to, such as a monthly newsletter or product updates, with how many people are on it and who. **Lists** in the sidebar shows them; a list's page has its subscribers (search, filter by status, numbered pages), their language and the list's own fields (company, plan…), which campaigns will use as variables. People can be added by hand, only after ticking that they agreed to receive the list. **Unsubscribe** marks someone as having left: adding them again later updates their details but never subscribes them again; only they can. **Erase** removes a person from every list at their request, keeping only a fingerprint (a hash) of the address so they aren't added again. Admins give the **Lists and campaigns** right to the people who may manage lists. Nothing is sent yet: campaigns, the subscribe page and the API come next. See [Lists](https://gentlemail.dev/docs/guides/lists/). ([#65](https://github.com/Softwaiz/gentlemail/pull/65), [#70](https://github.com/Softwaiz/gentlemail/pull/70))
- Lists through the API: an API key can hold the new **Lists** permission, Read and/or Write on every list or on chosen ones, apart from its mailboxes, so a product adds the people who sign up without being able to touch mail. `PUT /api/v1/lists/:id/subscribers` adds or updates one person or up to 100, and never subscribes again someone who left: the answer says `not_resubscribed`. `DELETE` unsubscribes, `PATCH` changes details, and `GET` reads lists, counts and subscribers. A subscriber in an answer or a webhook has only that list's fields, and only a key for all lists can change someone's address. Webhooks can send `subscriber.subscribed` and `subscriber.unsubscribed`. See [Lists and subscribers](https://gentlemail.dev/docs/api/lists/). ([#66](https://github.com/Softwaiz/gentlemail/pull/66))
- Assistants and the SDK can use lists: someone with the **Lists and campaigns** right can give an assistant Read and Write on lists when connecting it, and it gets three tools: `list_lists`, `find_subscribers` and `add_subscriber`. If that right is taken away, their assistants lose the lists at once. An API key with the Lists permission gets the same tools on `/mcp`. The SDK has `lists` and `subscribers` (in its next version, 0.2.0). ([#67](https://github.com/Softwaiz/gentlemail/pull/67))
- Amazon SES, which campaigns and confirmation emails will be sent through (never Cloudflare): admins connect it in **Campaigns → Settings**, a new page in the sidebar's **Campaigns** group (next to **Lists**), with an access key and a region. GentleMail checks the keys with SES before saving them, stores them encrypted, and shows the account's status (sandbox, production, or paused by AWS) and its limits. See [Sending campaigns](https://gentlemail.dev/docs/guides/sending/). ([#72](https://github.com/Softwaiz/gentlemail/pull/72))
- **Admin → Updates**, the last Admin tab: the version running and the **Check for new versions** switch, which used to sit at the bottom of the Admin page. ([#75](https://github.com/Softwaiz/gentlemail/pull/75))
- Empty API keys, Connected assistants, Webhooks, Domains and Mailboxes tabs show a small drawing and how to add the first one; Mailboxes says to add a domain first when there's none. ([#75](https://github.com/Softwaiz/gentlemail/pull/75))
- **Track opens**, a switch on each campaign, off by default. With it on, each email loads its header image (or an invisible 1×1 image when there's none) from an address of its own, and the campaign's page shows how many people opened it and the share of those sent (or not sure it went), saying plainly that it's approximate (Apple Mail loads images in advance, Gmail loads them once, many apps block them). A wrong address gets an invisible image and records nothing; emails keep their image after the campaign is deleted. See [Opens](https://gentlemail.dev/docs/guides/campaigns/#opens). ([#80](https://github.com/Softwaiz/gentlemail/pull/80))

### Security
- Assistants get the same rule as API keys: one connected with Lists **Write** but not **Read** sees only what it sent when it adds someone already on the list. The Security page no longer reads list names for people who can't be given list access. ([#83](https://github.com/Softwaiz/gentlemail/pull/83))
- Lists API, after review: a key with **Write** but not **Read** on a list no longer sees the people it adds, changes or unsubscribes. Answers hold only what the call sent, with the id, address, status and result. A key for some lists can't replace a person's name or language, which every list shares; it may fill in an empty one, and adding someone again keeps theirs. Someone erased while a webhook about them was on its way is no longer sent, and the delivery is dropped. A very large `page` is refused (`422 invalid_page`) instead of failing, and a change or unsubscribe made while the person is erased answers `404` instead of `500`. ([#82](https://github.com/Softwaiz/gentlemail/pull/82))

### Changed
- Connecting Amazon SES: the **Connect Amazon SES** and **Change keys** dialogs show how to create the keys, step by step, with the IAM policy and a **Copy** button. When AWS refuses, the message says what it refused and in which region ("AWS refused ses:GetAccount in eu-west-1") and to check the region first, since keys that work are refused in a region where SES isn't set up; what AWS answered is written to the Worker's logs. ([#87](https://github.com/Softwaiz/gentlemail/pull/87))
- The docs and the README list everything GentleMail contacts outside your Cloudflare account (the daily check for new versions, DNS checks, webhooks, Amazon SES), what each sends and how to stop it. See [What GentleMail contacts](https://gentlemail.dev/docs/deploy/#what-gentlemail-contacts). ([#81](https://github.com/Softwaiz/gentlemail/pull/81))
- **Admin** is one page with tabs: **Domains** (also `/admin`), **Users** and **Mailboxes**, each with its own address, then the API tabs (**API keys**, **Connected assistants**, **Webhooks**, **Quick reference**) and **Updates**. The sidebar's **API & webhooks** link is gone: keys and webhooks reach every mailbox, so they are with the instance's settings. ([#75](https://github.com/Softwaiz/gentlemail/pull/75))
- Admin's tabs drop the card around them: a headline with its description, cards only on the items (a domain, a webhook, an assistant) or the table. The main button (**New domain**, **New key**…) sits right of the headline; on a phone it's in a bar at the bottom of the screen. **Copy** turns into **Copied** with a short animation. ([#75](https://github.com/Softwaiz/gentlemail/pull/75))
- The Mailboxes table no longer keeps the address pinned when it scrolls sideways: long addresses hid the other columns. ([#75](https://github.com/Softwaiz/gentlemail/pull/75))
- The sidebar's open page is marked with a soft lime tint and lime text instead of a lime bar on its side, and the **Campaigns** group (Lists, Settings) sits in its own light panel, so its Settings reads as the campaigns'. ([#72](https://github.com/Softwaiz/gentlemail/pull/72))
- A section's button (**New key**, **New webhook**, **New user**…) sits on the right of its title and description; on a phone it goes under them and fills the width. ([#74](https://github.com/Softwaiz/gentlemail/pull/74))
- **API & webhooks** is split into tabs: **API keys**, **Connected assistants**, **Webhooks** and **Quick reference**, each with its own address (`/admin/api/keys`, `/admin/api/webhooks`…) and how many it holds. Long lists come 50 at a time with page numbers, so the page stays quick however many keys, assistants or webhooks there are, and the other tabs are loaded ahead so switching is instant. On a phone the tabs scroll sideways. ([#74](https://github.com/Softwaiz/gentlemail/pull/74))
- The code examples on **API & webhooks** (the SDK, `curl`, the webhook request) are in color, like in an editor. The colors are worked out on the server, so the page loads no highlighter. ([#73](https://github.com/Softwaiz/gentlemail/pull/73))
- Tables stay tables on a phone: they scroll sideways, with the first column (the person, mailbox, user, key or assistant) pinned on the left, instead of turning into a stack of cards. In Lists, Admin, API & webhooks and connected assistants. ([#70](https://github.com/Softwaiz/gentlemail/pull/70))
- In the campaign editor, typing `{{` opens the list of variables where you're typing, then asks what people without the value get, and writes it in (`{{first_name | "there"}}`). **Variable** in the message's toolbar opens the same list, and the button's text and link take variables too. A **Send…** that can't go yet says why when clicked, each missing item taking you to its field, instead of doing nothing. The preview of a campaign that has started shows its subject again, and a long name in a menu (such as **Preview as** with someone's address) is cut short instead of widening the page. ([#84](https://github.com/Softwaiz/gentlemail/pull/84))
- A campaign's paragraphs are spaced in the email as in the editor: Enter starts the next line, and only an empty line leaves a gap. Each paragraph used to get extra space after it, so one Enter looked like a skipped line and an empty line like two or three (the ready templates too). ([#85](https://github.com/Softwaiz/gentlemail/pull/85))

### Fixed
- In **New key** and **Edit access**, the mailbox and list grids keep the names pinned on the left (about 40% of the width) and their header at the top, and scroll both ways: on a phone, addresses no longer break letter by letter. ([#74](https://github.com/Softwaiz/gentlemail/pull/74))
- A dialog taller than the screen (**New key** and **Edit access** on a phone, with many mailboxes or lists) was cut off and couldn't scroll. Dialogs now scroll, and their buttons stay at the bottom. ([#74](https://github.com/Softwaiz/gentlemail/pull/74))
- On a phone, text fields were 16px, bigger than everything around them (as in **New webhook**). They are 14px like the rest of the app on every screen, and Safari on iPhone no longer zooms in when you tap one. ([#74](https://github.com/Softwaiz/gentlemail/pull/74))

### Upgrading
- Migration `0020_campaign_conditions.sql` (a campaign's segment conditions). With the Deploy button's setup it's applied on the push; otherwise run `npx wrangler d1 migrations apply DB --remote` right after deploying. ([#86](https://github.com/Softwaiz/gentlemail/pull/86))
- Migration `0017_list_pages.sql` (confirmation requests and rate limits for the public list pages). With the Deploy button's setup it's applied on the push; otherwise run `npx wrangler d1 migrations apply DB --remote` right after deploying. ([#78](https://github.com/Softwaiz/gentlemail/pull/78))
- Migration `0019_campaign_opens.sql` (the Track opens switch on campaigns, and when each person first opened one). With the Deploy button's setup it's applied on the push; otherwise run `npx wrangler d1 migrations apply DB --remote` right after deploying. ([#80](https://github.com/Softwaiz/gentlemail/pull/80))
- Optional: to protect subscribe pages with Cloudflare Turnstile, set `TURNSTILE_SITE_KEY` in `vars` and the secret `TURNSTILE_SECRET_KEY` (`npx wrangler secret put TURNSTILE_SECRET_KEY`). Without them, subscribe pages work with rate limits only. ([#78](https://github.com/Softwaiz/gentlemail/pull/78))
- Migrations `0015_senders.sql` (senders, the do-not-send list, a list's sender) and `0016_sender_identities.sql`. With the Deploy button's setup they're applied on the push; otherwise run `npx wrangler d1 migrations apply DB --remote` right after deploying. ([#77](https://github.com/Softwaiz/gentlemail/pull/77))
- If you connected Amazon SES, replace the keys' IAM policy with the one in [Sending campaigns](https://gentlemail.dev/docs/guides/sending/#create-keys-for-gentlemail): it adds the SES identity, configuration set and sending permissions, and `sns:CreateTopic`, `sns:SetTopicAttributes` and `sns:Subscribe` on `gentlemail-*` topics. Bounce reports also need `PUBLIC_URL` to be this GentleMail's https address. ([#77](https://github.com/Softwaiz/gentlemail/pull/77))
- Migration `0018_campaigns.sql` (campaigns, their lists, language versions and templates, who each one is sent to, and replies to them). With the Deploy button's setup it's applied on the push; otherwise run `npx wrangler d1 migrations apply DB --remote` right after deploying. ([#76](https://github.com/Softwaiz/gentlemail/pull/76))
- Campaigns are sent by a Durable Object, `CampaignSender` (binding `CAMPAIGN_SENDER`), added to `wrangler.jsonc` with its migration: a `git pull` brings it, and the deploy creates it. If your `wrangler.jsonc` is your own, copy its `durable_objects` and `migrations` blocks. Replies come back to tagged addresses (`hello+c42@…`): Email Routing must send them to the Worker, with a catch-all rule for the domain or one per address. ([#79](https://github.com/Softwaiz/gentlemail/pull/79))
- New secret `SETTINGS_KEY`, at least 32 characters (`openssl rand -hex 32`): `npx wrangler secret put SETTINGS_KEY` from `apps/mail`. It encrypts the Amazon SES keys; without it SES can't be connected, and everything else works as before. Keep it: if it changes, SES has to be connected again. ([#72](https://github.com/Softwaiz/gentlemail/pull/72))
- Migration `0014_list_grants.sql` (the Lists permission on API keys), applied with `0013_lists.sql`. ([#66](https://github.com/Softwaiz/gentlemail/pull/66))
- Migration `0013_lists.sql` (lists, subscribers and the Lists and campaigns right). With the Deploy button's setup it's applied on the push; otherwise run `npx wrangler d1 migrations apply DB --remote` right after deploying, or signing in fails. ([#65](https://github.com/Softwaiz/gentlemail/pull/65))

## 0.10.0 (2026-12-03)

### Added
- The README has an **Install with Appflare** button next to **Deploy to Cloudflare**, for people who run [Appflare](https://appflare.dev): it installs a packaged release with no repository of your own, and you update it from Appflare. ([#56](https://github.com/Softwaiz/gentlemail/pull/56))

### Fixed
- Letting Wrangler write the new database's ID into `wrangler.jsonc` no longer makes a later `git pull` conflict on the whole file. Wrangler lays out the file again when it adds something; the file now comes in that layout, so only the ID changes. No setting changed. ([#49](https://github.com/Softwaiz/gentlemail/pull/49))

### Upgrading
- If you edited `wrangler.jsonc`, pulling this release can conflict there, once. Keep your file and put it in the new layout: see [Updating](https://gentlemail.dev/docs/updating/#a-conflict-in-wranglerjsonc). ([#49](https://github.com/Softwaiz/gentlemail/pull/49))

## 0.9.0 (2026-12-02)

### Added
- Drafts. What you write is saved as you write it, and is there when you come back, on any device: closing the tab, reloading, losing the connection or being signed out no longer loses a message. **Drafts** below **Sent** lists yours; a reply being written shows at the end of its conversation, and **Reply** opens it. Files are uploaded when you add them and kept with the draft. Two windows on the same draft never overwrite each other: the second asks which version to keep. Delete drafts from the list without opening them: one with its trash button (also on a reply's draft in its conversation), or several selected at once, with **Undo** for a few seconds. Drafts are private to the person writing them. See [Drafts](https://gentlemail.dev/docs/guides/drafts/). ([#57](https://github.com/Softwaiz/gentlemail/pull/57))

### Changed
- On a phone, the composer's formatting buttons stay on one line that you swipe sideways, instead of wrapping onto a second line; the edge fades where more buttons are hidden. Their hints are the app's own tooltips, with the keyboard shortcut. ([#57](https://github.com/Softwaiz/gentlemail/pull/57))
- **New message** opens a panel at the bottom right, over the page you're on, as in Gmail. It stays while you move between folders and conversations, and comes back after a reload. Its header collapses it (it slides down to its header; the chevron turns to open it again), opens it full screen, or closes it (it's saved and kept in Drafts, and the notice offers **Open**). Two can be open side by side, fewer on a narrow screen; on a phone, **New message** floats at the bottom right of mail lists instead of sitting in the header, and the message is a sheet over the whole screen that grows out of it, collapsed to a bar along the bottom that slides back up when you tap it. While the menu is open, it covers the bar and the button. Sending slides it away and a notice offers **View message**. ([#57](https://github.com/Softwaiz/gentlemail/pull/57))
- **Reply**, **Reply all** and **Forward** open the composer inside the conversation, under the last message, instead of another page. ([#57](https://github.com/Softwaiz/gentlemail/pull/57))
- Notices (sent, saved, errors) show at the top of the screen, since the bottom is where messages are written. ([#57](https://github.com/Softwaiz/gentlemail/pull/57))
- Rounder corners across the webmail: every corner is about 4 px rounder (buttons and fields 8 px instead of 4, dialogs and cards 10 to 12 px instead of 6 to 8). Buttons that are only an icon are round: the actions on a message row, the menu button on phones, a dialog's close button. On a phone, the buttons for selected messages show their name in a tooltip, and the red one (Trash, Delete forever) keeps its word. ([#58](https://github.com/Softwaiz/gentlemail/pull/58))

### Upgrading
- Migration `0012_drafts.sql` (drafts and their files). With the Deploy button's setup it's applied on the push; otherwise run `npx wrangler d1 migrations apply DB --remote` right after deploying. Until then, sending works, but drafts aren't saved. ([#57](https://github.com/Softwaiz/gentlemail/pull/57))

## 0.8.1 (2026-11-25)

### Fixed
- In a mailbox's signature settings, changing the logo's width or link after writing in the signature no longer moves the focus back to the signature, which put the rest of what you typed there and stopped the width from being dragged. The width uses the app's own slider, and **Remove logo** is red. ([#53](https://github.com/Softwaiz/gentlemail/pull/53))

## 0.8.0 (2026-11-25)

### Added
- Admins are told when a newer version of GentleMail is out: a notice with what changed, what to do before updating (for every release in between) and how to update. Nothing is installed by itself. About once a day GentleMail reads the list of releases on gentlemail.dev, from where Cloudflare's headers show your Worker's domain; turn it off with **Check for new versions** in **Admin**. See [Updating](https://gentlemail.dev/docs/updating/#being-told-about-releases). ([#51](https://github.com/Softwaiz/gentlemail/pull/51))
- Formatted signatures, written with the composer's toolbar in **Mailbox settings** or on the mailbox's admin page, with a preview. A signature can have a logo (PNG, JPEG or GIF, up to 200 KB) left of the text or above it, with a width and a link. The logo is sent inside each message, replies and forwards included. See [Signatures](https://gentlemail.dev/docs/guides/signatures/). ([#50](https://github.com/Softwaiz/gentlemail/pull/50))

### Changed
- Signatures are set off by a thin line instead of two dashes, and no longer have a text colour, which kept sent messages on a white page in the webmail's dark theme. The line can be turned off for each mailbox. Existing signatures keep their words; the plain-text version keeps the dashes. ([#50](https://github.com/Softwaiz/gentlemail/pull/50))
- A message that would carry more than 32 files, images inside it included, is refused with a clear message instead of failing at the email service (`422` in the API). ([#50](https://github.com/Softwaiz/gentlemail/pull/50))
- The deploy guide recommends cloning GentleMail into your own repository, where a release is one `git pull`, and says that the Deploy button's copy doesn't follow releases. [Updating](https://gentlemail.dev/docs/updating/) gives the commands for each way of installing, and how to move from a button copy to a clone. ([#44](https://github.com/Softwaiz/gentlemail/pull/44))
- If the editor fails while you write, the rest of the page stays, and your text goes on in a plain field you can send. ([#42](https://github.com/Softwaiz/gentlemail/pull/42))
- The workflow that makes releases does nothing in copies of the repository, where it failed on every push to `main`. ([#42](https://github.com/Softwaiz/gentlemail/pull/42))

### Fixed
- Images inside a message stay in place when you reply to it or forward it. They arrived as broken pictures, and a forward added them as loose files. In a reply, an image that would take the message past the limits is left out of the quote. ([#45](https://github.com/Softwaiz/gentlemail/pull/45))
- Adding a link is no longer lost when the text it was for changed while its card was open. ([#42](https://github.com/Softwaiz/gentlemail/pull/42))

### Upgrading
- Migration `0011_signatures.sql` (formatted signatures and logos). With the Deploy button's setup it's applied on the push; otherwise run `npx wrangler d1 migrations apply DB --remote` right after deploying. Until then, sending works with the plain signatures, but mailbox settings can't be saved. ([#50](https://github.com/Softwaiz/gentlemail/pull/50))

## 0.7.2 (2026-11-24)

### Fixed
- Files attached to a message arrive as they were sent. Files sent from the webmail or with `POST /api/v1/send`, and those passed on by a forward, could reach the recipient as base64 text, a third larger and impossible to open. The copies in **Sent** are intact: once updated, forward the message to send its files again. ([#46](https://github.com/Softwaiz/gentlemail/pull/46))

## 0.7.1 (2026-11-23)

### Fixed
- The page no longer goes blank while writing a message. It happened when the mouse pointer was over a link or an address in the message and you kept typing, and the message was lost. ([#40](https://github.com/Softwaiz/gentlemail/pull/40))
- Pressing Enter in To, Cc, Bcc or Subject no longer sends the message; only **Send** does. A message with nothing written and no file attached isn't sent either: the composer says so. Forwarding without adding a word still works, and the API is unchanged. ([#40](https://github.com/Softwaiz/gentlemail/pull/40))

## 0.7.0 (2026-11-23)

### Added
- Formatting in the webmail composer: bold, italic, underline, strikethrough, subscript, superscript, links, bulleted and numbered lists, quotes and inline code, from a toolbar or keyboard shortcuts (Ctrl/⌘ B, I, U, K…). Messages go out as HTML with a matching plain-text part. Only this formatting is sent, whatever the page posts. ([#32](https://github.com/Softwaiz/gentlemail/pull/32))
- Password fields (sign-in, first-run setup, adding a user) have a button on the right to show or hide what you typed. The password is hidden again when the form is sent. ([#37](https://github.com/Softwaiz/gentlemail/pull/37))
- The webmail in French. Each person picks English, Français or "Same as browser" in the menu under their name; the choice is saved on their account and follows them to every device. Without a choice, the webmail follows the browser's language, then English. Dates and sizes follow the language too. The API, webhooks, MCP tools and the text GentleMail adds to outgoing mail stay in English; when replying, the composer shows that line exactly as it is sent. [Languages](https://gentlemail.dev/docs/guides/languages/) explains how to add one. ([#37](https://github.com/Softwaiz/gentlemail/pull/37))

### Changed
- The 25 MB limit on a sent message now counts its text and HTML, not only its attachments, in the webmail and in `POST /api/v1/send`. A send just over it with attachments, which the email service would have refused anyway, now gets `422` with "The message and its attachments exceed the 25 MB limit." ([#32](https://github.com/Softwaiz/gentlemail/pull/32))
- A wrong password on the sign-in page keeps the email filled in and puts the cursor back in the password field; a wrong setup token or too short a password on the setup page keeps the name and email. The card gives a short shake, except when the device asks for reduced motion. ([#37](https://github.com/Softwaiz/gentlemail/pull/37))

### Security
- A link to a GentleMail page could make it show any text in its message box (for example `/login?err=Your account is locked, call…`). Each page now shows only its own messages, chosen by a code in the link; anything else, including another page's code, is ignored. ([#37](https://github.com/Softwaiz/gentlemail/pull/37))

### Fixed
- Very long messages in scripts such as Chinese or Japanese are saved properly: the Sent copy, and received mail, measured their size in characters while the database counts bytes. A long sent message could go out and then fail to be saved, showing "Sending failed" and inviting a second send. Its HTML now goes to storage, as for received mail. ([#32](https://github.com/Softwaiz/gentlemail/pull/32))
- On phones, the buttons that act on the selected conversations (Archive, Spam, Trash and the others) have names for screen readers; they were announced only as "button". ([#38](https://github.com/Softwaiz/gentlemail/pull/38))

### Upgrading
- New migration `0010_user_language.sql` (each person's language). With the Deploy button's setup it's applied on the push; otherwise run `npx wrangler d1 migrations apply DB --remote` right after deploying, or signing in fails.

## 0.6.1 (2026-11-19)

### Added
- The [MCP docs page](https://gentlemail.dev/docs/mcp/) has its own social card, shown when its link is shared: the assistants it works with, and "Only what you allow". ([#29](https://github.com/Softwaiz/gentlemail/pull/29))

### Security
- Read no longer lets an API key or an AI assistant mark or move messages. That's a new permission, **Organize** (mark read or unread, star, archive, spam, trash, back to the inbox), ticked per mailbox beside Read and Send. Before, an assistant allowed only to read a mailbox could still archive or trash its mail. A read-only assistant no longer sees or can call the `update_message` tool (no assistant can call a tool it isn't shown), and the API answers `403 organize_required`. Organize works without Read, so a program can file a message by its ID from a webhook. `GET /api/v1/mailboxes` lists `"organize"` among a mailbox's permissions. ([#30](https://github.com/Softwaiz/gentlemail/pull/30))

### Upgrading
- Migration `0009_organize_permission.sql`. **No existing key or assistant gets Organize.** Tick it on API keys that mark or move messages (**Admin → API & webhooks → Edit access**), or they get `403 organize_required`; connect assistants again to give it to them. See [Updating](https://gentlemail.dev/docs/updating/). ([#30](https://github.com/Softwaiz/gentlemail/pull/30))

## 0.6.0 (2026-11-19)

### Added
- An [MCP server](https://gentlemail.dev/docs/mcp/) at `/mcp`, so AI assistants such as Claude, ChatGPT or Cursor can search, read, mark and answer your mail. You connect one by signing in and ticking what it may read and send, mailbox by mailbox; it never reaches more than you can open. **Security → Connected assistants** lists yours, with a **Disconnect** button; admins see everyone's on API & webhooks. API keys work on `/mcp` too. ([#27](https://github.com/Softwaiz/gentlemail/pull/27))
- The [Updating guide](https://gentlemail.dev/docs/updating/) lists every release that changes the database, with its migration, and the steps from 0.5 to 0.6. The MCP page has examples of what to ask an assistant. ([#27](https://github.com/Softwaiz/gentlemail/pull/27))
- `GET /api/v1/messages` takes `q` to search subject, sender, recipients (To and Cc) and text, as the webmail's search does. ([#27](https://github.com/Softwaiz/gentlemail/pull/27))
- An automated test, run on every pull request, that checks API keys reach exactly the mailboxes they are allowed to: each kind of grant (all mailboxes, a domain, a mailbox; read, send) on every `/api/v1` endpoint, including look-alike domains, subdomains, revoked keys and replies. ([#26](https://github.com/Softwaiz/gentlemail/pull/26))
- The JavaScript SDK, [`gentlemail` on npm](https://www.npmjs.com/package/gentlemail): send, read, reply and verify webhooks, typed, on Workers, Node, Deno and Bun. It has its own versions ([packages/sdk/CHANGELOG.md](packages/sdk/CHANGELOG.md)) and a [docs page](https://gentlemail.dev/docs/sdk/). The webhook docs now describe the `ping` test event. ([#17](https://github.com/Softwaiz/gentlemail/pull/17))
- A **Before you start** section at the top of the [deploy guide](https://gentlemail.dev/docs/deploy/): what you need (a domain on Cloudflare, the Workers Paid plan, a GitHub account) and what it costs. The deploy guide is now the one place that explains deploying; the website's /deploy page leads there. ([#22](https://github.com/Softwaiz/gentlemail/pull/22))
- The docs header shows the "gentlemail." wordmark with a "docs" label, as on the social card, instead of the "g." icon and typed title. ([#24](https://github.com/Softwaiz/gentlemail/pull/24))
- The docs have a social card (shown when a docs link is shared), a footer like the website's with links back to it, and on phones a menu that unrolls from the header with its groups arriving one after another, like the website's. ([#23](https://github.com/Softwaiz/gentlemail/pull/23))
- An [SDK changelog](https://gentlemail.dev/docs/sdk/changelog/) page in the docs, and every section of the SDK page says which SDK version added it. ([#20](https://github.com/Softwaiz/gentlemail/pull/20))
- The Quick reference on API & webhooks shows each example with the JavaScript SDK or over HTTP (one switch, remembered in the browser), with links to the SDK guide, API reference and webhook docs. ([#21](https://github.com/Softwaiz/gentlemail/pull/21))
- A theme choice in the user menu: Dark, Light or Same as device. It applies at once and is remembered in that browser. ([#21](https://github.com/Softwaiz/gentlemail/pull/21))

### Fixed
- The webmail's search also looks in Cc, as the API's does, and finds `%` and `_` as typed instead of treating them as wildcards. ([#27](https://github.com/Softwaiz/gentlemail/pull/27))
- Signing in with a recovery code shows how many are left, then offers to continue to the page you were opening, instead of dropping it. ([#27](https://github.com/Softwaiz/gentlemail/pull/27))
- `GET /api/v1/messages` with `limit=0` returned 25 messages; it now returns 1, as values out of range are brought to 1–100. ([#27](https://github.com/Softwaiz/gentlemail/pull/27))
- A reply through the API to a message sent from your own mailbox, without `to`, went back to that mailbox. It now goes to the original recipients, as in the webmail. ([#27](https://github.com/Softwaiz/gentlemail/pull/27))

### Security
- Resetting someone's two-step verification also disconnects their AI assistants and cancels their unfinished assistant sign-ins. ([#27](https://github.com/Softwaiz/gentlemail/pull/27))
- Changing a person's password in Admin, your own included, also disconnects their AI assistants and cancels their unfinished assistant sign-ins. Changing your own also signs you out in your other browsers. ([#27](https://github.com/Softwaiz/gentlemail/pull/27))
- The page you return to after signing in can no longer be another site, written as `/\example.com` or with a tab or line break after the first `/`. ([#27](https://github.com/Softwaiz/gentlemail/pull/27))

### Changed
- In the API key dialog, on an instance without domains, an admin's mailbox list is headed "Mailboxes" instead of "Other mailboxes". ([#27](https://github.com/Softwaiz/gentlemail/pull/27))
- The README shows the product: the GentleMail banner, and screenshots of the inbox, API & webhooks and the phone layout. ([#25](https://github.com/Softwaiz/gentlemail/pull/25))
- The webmail is dark by default; it used to follow the device, so phones in light mode showed it in cream. ([#21](https://github.com/Softwaiz/gentlemail/pull/21))
- On phones, the menu opens as a full-screen layer over the page, with the mailbox switcher, folders and your account, instead of unfolding above the inbox. The top bar stays at the top while you scroll. ([#21](https://github.com/Softwaiz/gentlemail/pull/21))
- The webmail uses Google Sans, like the website and the docs, and the GentleMail logo: the "gentlemail." wordmark in the sidebar and on the sign-in screens, and the "g." icon as its favicon. An instance renamed with `APP_NAME` keeps showing its own name. ([#21](https://github.com/Softwaiz/gentlemail/pull/21))
- API & webhooks and Admin fit on phones and tablets: their tables become cards, code samples scroll inside their box, and long webhook URLs and errors no longer push the page sideways. ([#21](https://github.com/Softwaiz/gentlemail/pull/21))

### Upgrading
- Migrations `0007_oauth.sql` and `0008_oauth_retry.sql` add the tables for assistant sign-ins. **Apply them with the deploy:** until they run, the API, **API & webhooks** and **Security** fail. The new `ratelimits` entry in `wrangler.jsonc` limits assistant app registrations per address; copy it if you keep your own `wrangler.jsonc`. Once applied, nothing changes until someone connects an assistant. See [Updating](https://gentlemail.dev/docs/updating/#from-05-to-06). ([#27](https://github.com/Softwaiz/gentlemail/pull/27))

## 0.5.0 (2026-11-16)

### Added
- Documentation at [gentlemail.dev/docs](https://gentlemail.dev/docs/), with search: deploying, updating (including database migrations), two-step verification, spam, the API (keys, sending, reading, errors), webhooks and recipes, and this changelog. It lives in the repository (`apps/docs`), so docs change in the same pull request as the code. ([#13](https://github.com/Softwaiz/gentlemail/pull/13))

### Changed
- The docs use Google Sans, like gentlemail.dev. ([#14](https://github.com/Softwaiz/gentlemail/pull/14))

## 0.4.0 (2026-11-16)

### Added
- Two-step verification with any authenticator app: set up from **Security** (the menu under your name) with a QR code, 10 single-use recovery codes to download or copy, new codes on demand, and turning it off with a code. Signing in asks for the code after the password; 5 wrong codes and the password is needed again, and a code can't be reused. ([#10](https://github.com/Softwaiz/gentlemail/pull/10))
- Admins can require two-step verification for everyone (people without it can only open Security until it's set up), see who has it on, and reset it for someone who lost their phone. ([#10](https://github.com/Softwaiz/gentlemail/pull/10))
- Admins see the running version at the bottom of the sidebar, linked to the changelog. A build with changes not yet released shows `+dev` after the last release number (`0.3.0+dev`). Each release is tagged `vX.Y.Z` on GitHub with its changelog section as release notes. ([#9](https://github.com/Softwaiz/gentlemail/pull/9))

### Upgrading
- Migration `0006_mfa.sql` adds the two-step columns and tables. Nothing changes for anyone until they turn it on or an admin requires it.

## 0.3.0 (2026-11-16)

### Added
- This changelog, and [AGENTS.md](AGENTS.md) with the rules for changing the repository: every pull request adds its changelog lines. ([#8](https://github.com/Softwaiz/gentlemail/pull/8))
- API keys get **Read** and/or **Send** on all mailboxes, on a whole domain (mailboxes added to it later included) or on the mailboxes you pick, and **Edit access** changes an existing key's access without replacing the key. `GET /api/v1/mailboxes` returns the key's `permissions` on each mailbox. ([#6](https://github.com/Softwaiz/gentlemail/pull/6))
- README: tech stack, database and migration commands (plain SQL, no ORM), monorepo layout, every script, and an explicit note that no Cloudflare API token or account ID is ever needed. ([#5](https://github.com/Softwaiz/gentlemail/pull/5))

### Changed
- Replying through the API with `reply_to_message_id` needs Read on the mailbox as well as Send, since the reply quotes and threads the original. ([#6](https://github.com/Softwaiz/gentlemail/pull/6))
- Opening a conversation marks it read through a server action once it's on screen, instead of while the page loads. ([#7](https://github.com/Softwaiz/gentlemail/pull/7))

### Fixed
- Conversations of more than 100 messages open again, and bulk actions (archive, trash, mark read…) work on selections holding more than 100 messages. ([#7](https://github.com/Softwaiz/gentlemail/pull/7))
- An incoming reply with a very long `References` header (a long email chain) is stored instead of failing. ([#7](https://github.com/Softwaiz/gentlemail/pull/7))
- Command-line deploy instructions: the first deploy creates the database before migrations run, and `deploy` needs a `build` first. ([#5](https://github.com/Softwaiz/gentlemail/pull/5))

### Upgrading
- Migration `0005_api_key_grants.sql` runs on deploy. Existing keys keep exactly the access they had (one mailbox or all mailboxes, with their read/send scopes). Keys with no known scope get no access.

## 0.2.0 (2026-11-16)

### Added
- "Not found" and "Access restricted" pages with the right HTTP status (404 / 403): for an unknown page, mailbox, conversation, domain or webhook, and for a mailbox or admin page you aren't allowed to open. They show inside the app, with a way to sign in as someone else. ([#4](https://github.com/Softwaiz/gentlemail/pull/4))

### Fixed
- Deleting a mailbox returns to the mailbox list instead of showing "Not found". ([#4](https://github.com/Softwaiz/gentlemail/pull/4))
- Confirm buttons such as "Delete forever" use the destructive colour, and their text stays readable on hover. ([#4](https://github.com/Softwaiz/gentlemail/pull/4))

## 0.1.0 (2026-11-13)

First public release.

### Added
- Multi-domain webmail on Cloudflare Workers: domains, mailboxes and users managed in Admin, with each person given access to the mailboxes they need.
- Receiving through Email Routing, storage in D1 and R2, sending with Cloudflare Email Service. Conversations, search, attachments, signatures, sender name per mailbox.
- Spam folder with rules, per-mailbox allowed and blocked senders, learning from "Spam" / "Not spam", and a 30-day purge.
- REST API with API keys, and signed webhooks (`message.received`, `message.sent`) with retries. ([#1](https://github.com/Softwaiz/gentlemail/pull/1))
- Sanitised HTML mail display with remote images blocked by default, theme-aware mail bodies.
- Deploy to Cloudflare button, `/setup` with a one-time `SETUP_TOKEN`, MIT license. ([#2](https://github.com/Softwaiz/gentlemail/pull/2))
- The Worker name comes from `wrangler.jsonc`, and a complete deploy guide covers setup, domains, testing, configuration, updating and troubleshooting. ([#3](https://github.com/Softwaiz/gentlemail/pull/3))
