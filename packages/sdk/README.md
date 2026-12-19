# gentlemail

**The TypeScript email SDK for Cloudflare Workers and Node.** Send and receive email, reply in threads, add the people who sign up to your newsletter lists, and verify webhooks, through your own [GentleMail](https://gentlemail.dev): the open-source email platform you deploy on your own Cloudflare account.

```sh
npm install gentlemail
```

- **Email API**: send from any of your domains, list and read messages, archive or star them, reply in the thread, download attachments.
- **Newsletter lists**: add, update and unsubscribe subscribers from your product, with their language and your own fields.
- **Webhooks**: verify a delivery's signature in one call and get a typed event: mail received or sent, someone joined or left a list, someone replied to a campaign.
- **Typed from end to end, no dependencies.** Runs on Cloudflare Workers, Node 20+, Deno and Bun.

Docs: [gentlemail.dev/docs/sdk](https://gentlemail.dev/docs/sdk/) · API: [gentlemail.dev/docs/api](https://gentlemail.dev/docs/api/) · Source: [GitHub](https://github.com/Softwaiz/gentlemail/tree/main/packages/sdk)

## What it covers

| You want to | With the SDK | Needs |
| --- | --- | --- |
| Send transactional email (receipts, alerts, sign-in links) | `mail.send()` | a key with **Send** on the mailbox |
| Read, file and answer incoming mail | `mail.messages.*`, `mail.attachments.download()` | **Read**, **Organize**, **Send** |
| Keep a newsletter list in step with your product | `mail.lists.*`, `mail.subscribers.*` | the **Lists** permission, GentleMail 0.11.0+ |
| React to mail, signups and campaign replies | `verifyWebhook()` | a webhook's secret |

**Campaigns** (newsletters, announcements) are written and sent in GentleMail, through your configured campaign delivery service. The SDK's part is the audience: it adds the people who sign up in your product to the lists campaigns go to, and tells you when someone replies to one. There is no API to create or send a campaign yet.

## Send email from Cloudflare Workers or Node

```ts
import { GentleMail } from "gentlemail";

const mail = new GentleMail({ url: "https://mail.example.com", apiKey: env.GENTLEMAIL_KEY });

await mail.send({
  from: "support@example.com", // a mailbox the key can send from
  to: "Ada Lovelace <ada@example.org>",
  subject: "Your order has shipped",
  text: "It should arrive on Friday.",
  html: "<p>It should arrive on <b>Friday</b>.</p>",
  attachments: [{ filename: "invoice.pdf", content: pdfBytes }], // bytes or base64
});
```

## Read and reply to incoming email

```ts
const unread = await mail.messages.list({ mailbox: "support@example.com", unread: true });
const message = await mail.messages.get(unread[0].id); // with its text and HTML
await mail.messages.reply(message, { text: "Thanks, we're on it." }); // from the same mailbox, in the thread
await mail.messages.update(message.id, "archive"); // read, unread, star, unstar, archive, trash, spam, inbox

const file = await mail.attachments.download(message.attachments[0].url); // a Response you can stream
```

## Add signups to a newsletter list

<sup>Since 0.2.0, GentleMail 0.11.0 and later</sup>

```ts
const { result } = await mail.subscribers.add(LIST_ID, {
  email: user.email,
  first_name: user.firstName,
  language: user.locale, // "en" or "fr": which version of a campaign they get
  fields: { plan: user.plan, company: user.company }, // fields the list has; campaigns use them in variables and segments
});
// "added", "updated", or "not_resubscribed": someone who unsubscribed stays off the list.

await mail.subscribers.addMany(LIST_ID, users.map((u) => ({ email: u.email }))); // up to 100 at once
await mail.subscribers.update(LIST_ID, user.email, { fields: { plan: "pro" } });
await mail.subscribers.unsubscribe(LIST_ID, user.email); // when they close their account

const lists = await mail.lists.list(); // with their counts
const page = await mail.subscribers.list(LIST_ID, { status: "subscribed", q: "acme", page: 1 });
```

## Verify webhooks

```ts
import { GentleMail, verifyWebhook } from "gentlemail";

export default {
  async fetch(request: Request, env: Env) {
    const event = await verifyWebhook(request, env.WEBHOOK_SECRET).catch(() => null);
    if (!event) return new Response("Bad signature", { status: 401 });

    const mail = new GentleMail({ url: env.GENTLEMAIL_URL, apiKey: env.GENTLEMAIL_KEY });
    switch (event.event) {
      case "message.received": // a new email: answer it
        await mail.messages.reply(event.data, { text: "Got it, thanks!" });
        break;
      case "subscriber.unsubscribed": // someone left a list: update your own records
        await env.DB.prepare("UPDATE users SET newsletter = 0 WHERE email = ?").bind(event.data.email).run();
        break;
      case "campaign.replied": // someone answered a campaign: their reply is event.data.message
        console.log(`${event.data.subscriber.email} replied to ${event.data.campaign.name}`);
        break;
    }
    return new Response("OK");
  },
};
```

Events: `message.received`, `message.sent`, `subscriber.subscribed`, `subscriber.unsubscribed`, `campaign.replied` (since 0.2.1) and `ping`. With Express, verify the raw body: `verifyWebhook({ body: req.body, headers: req.headers }, secret)` behind `express.raw({ type: "application/json" })`.

## Errors

API errors throw `GentleMailError` with the HTTP `status` and a stable `code` (`mailbox_not_allowed`, `missing_body`, `not_found`, `erased`…). A refused webhook throws `WebhookVerificationError` with a `reason`: `bad_signature`, `expired`, `missing_headers` or `invalid_json`.

## About GentleMail

[GentleMail](https://gentlemail.dev) is open-source email on your own Cloudflare account: webmail for all your domains, newsletter lists and campaigns through your configured campaign delivery service, an HTTP API, signed webhooks and an MCP server for AI assistants. One deployment, your data, no per-contact pricing. [Deploy it](https://gentlemail.dev/docs/deploy/).

## Versions

The SDK is versioned apart from the app; see [CHANGELOG.md](CHANGELOG.md). It works with GentleMail 0.3.0 and later; lists and the subscriber and campaign events need 0.11.0.

MIT licensed.
