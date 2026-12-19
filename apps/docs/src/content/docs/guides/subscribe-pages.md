---
title: Subscribe pages
description: The public pages where people subscribe to a list, confirm by email and unsubscribe, the form to paste on your own site, and Turnstile.
---

Every [list](/docs/guides/lists/) has a public page where people subscribe themselves, without an account: `https://<your GentleMail>/l/<list id>`. Confirmation and unsubscribe links lead to pages on the same address. They're shown in the visitor's language (English or French, from their browser or the language they chose) and follow their device's light or dark mode.

## The subscribe page

Open a list: the **Subscribe page** section has its link, with **Copy** and **Open**. The page shows the list's name and description and asks for:

- an **email**;
- a **first name** and **last name**, both optional;
- the **language** their emails come in, set to their browser's language. It's stored on them, so campaigns written in it reach them in it.

The page answers the same way whatever happened: someone typing an address never learns whether it was already on the list.

## Confirmation

What happens next depends on the list's setting **Ask people who subscribe on the page to confirm by email** (**⋮ → Settings**):

- **On**: the person gets an email, in their language, with a link. The link opens a page with a **Confirm my subscription** button, and pressing it subscribes them: opening the link alone changes nothing, so the mail filters that open every link in incoming email can't subscribe anyone. Until they confirm, they don't appear on the list and nothing about them is saved but the request. The link works for 7 days; after that, they subscribe again for a new one. If the email can't be sent, nothing is kept.
- The email says only which list it's for. It never repeats the name typed on the form, so the form can't be used to send someone a stranger's words.
- **Off**: they're subscribed at once, with no email.

Cloudflare sends confirmation emails from the active mailbox an admin selects in the list settings. Until a sender is available, lists that require confirmation are closed to new subscriptions.

A few rules keep the page from being misused:

- Someone who [unsubscribed](#unsubscribing), bounced or was [erased](/docs/guides/lists/#erasing) can come back only by confirming by email, even on a list without confirmation. Confirming clears an erasure: they asked to come back. Until then, an erased address typed on the page puts nothing back in GentleMail. On a list without confirmation and without a sender, they can't come back from the page, and the thank-you page says so.
- Someone **Waiting for confirmation** (added that way by an import or the API) who subscribes on the page of a list without confirmation is subscribed at once.
- Nothing typed on the page changes what's known about someone already on a list until they confirm; on a list without confirmation, it only fills a name or language that was empty.
- An address on the do-not-send list (bounced or complained) gets no email, and a link sent before it was put there, or before it bounced on the list, no longer works.
- One address is sent at most 3 confirmation emails a day per list.
- One IP address can post the form 10 times an hour, whatever the outcome (a failed Turnstile challenge or a mistyped address counts too), and a list takes 300 valid subscriptions an hour from its page. Past that, the page says to wait.

New subscribers, from the page or by confirming, send the `subscriber.subscribed` [webhook](/docs/webhooks/).

## A form on your own site

The **Subscribe page** section also has the form to paste on your website, with **Copy**:

```html
<form method="post" action="https://mail.example.com/l/LIST_ID">
  <input type="email" name="email" required placeholder="you@example.com">
  <input type="text" name="first_name" placeholder="First name">
  <button type="submit">Subscribe</button>
</form>
```

Style it as you like. It accepts `email` (required), `first_name`, `last_name` and `language` (`en` or `fr`; without it, the browser's language is used). After subscribing, people land on a thank-you page on your GentleMail. With [Turnstile](#turnstile) on, people coming from your form first see the subscribe page filled in, with the challenge, and one click to finish.

## Unsubscribing

Every campaign carries an unsubscribe link (`/u/<token>`). It opens a page with:

- **Leave** the list, in red;
- **Leave every list from this sender**, when they're on other lists with the same sender.

It takes effect at once, sends no email, and says so. They're marked **Unsubscribed**, with the date and how they left (the link), and the `subscriber.unsubscribed` webhook is sent. As with unsubscribing by hand, an import or the API can't subscribe them again, and a confirmation link sent before no longer works. The page also lets them change the language their emails come in.

Mail apps such as Gmail and Apple Mail show their own **Unsubscribe** button: they post `List-Unsubscribe=One-Click` to the same address ([RFC 8058](https://www.rfc-editor.org/rfc/rfc8058)), which unsubscribes at once without a page; those are marked as left by the header.

The links are signed with `SETTINGS_KEY` and tied to one person and one list: they can't be made up or changed, they show nothing about anyone else, and they don't expire.

## Turnstile

[Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/) keeps bots off the subscribe page. It's optional: without it, the rate limits above still apply.

1. In the Cloudflare dashboard, **Turnstile → Add widget**. Add your GentleMail's hostname, and choose **Managed**.
2. Put the **site key** in `wrangler.jsonc`, in `vars`: `"TURNSTILE_SITE_KEY": "0x4AAA…"`.
3. Set the **secret key** as a secret: `npx wrangler secret put TURNSTILE_SECRET_KEY`.
4. Deploy. The subscribe page then shows the challenge, and a subscription without a solved one is refused.

Both are needed: with only one of them, Turnstile stays off.
