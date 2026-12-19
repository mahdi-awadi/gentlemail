---
title: Sending mail and campaigns
description: Configure mailboxes, confirmation messages and the optional campaign delivery service.
---

Cloudflare Email Service delivers mailbox messages, password invitations and subscription confirmations. Enable sending for each domain in Cloudflare. Add an active mailbox in **Admin → Mailboxes** to use it as a sender. **Campaigns → Settings → Senders** lists the active addresses.

## Campaign delivery

Cloudflare Email Service does not allow bulk marketing mail. To send campaigns, bind a separate Worker that delivers through a provider permitting this traffic. In the GentleMail Worker settings, add a service binding named `CAMPAIGN_DELIVERY` targeting that Worker. Leave it unconfigured to keep campaign delivery off. Keep `SETTINGS_KEY` for signed list links.

The binding receives a JSON POST to `/send` for each recipient. The object contains `from` (address and optional name), `to`, `subject`, `text`, `html`, optional `replyTo` and optional `headers`. Preserve the unsubscribe headers. Return a 2xx response after accepting the message, optionally with its ID in `X-Message-ID`. Return 429 to retry later, 422 for permanent rejection or 401, 403 or 404 to pause the campaign. Other failures leave delivery uncertain.

## The do-not-send list

In **Campaigns → Settings → Do not send**, admins can search, add and remove blocked recipients. Existing blocks remain in place. Handle new bounce and complaint reports with your delivery provider and add affected addresses to this list.
