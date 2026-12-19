<p align="center"><img src=".github/assets/gentlemail.png" alt="GentleMail: send and receive email on unlimited domains for $5/month. Open source, one-click deploy to Cloudflare."></p>

# GentleMail

Open-source, multi-domain webmail, email API and webhooks that run entirely on your own Cloudflare account.
One deployment serves any number of domains, mailboxes and people for the $5/month Workers Paid plan: no per-seat pricing, no API keys handed to a third party.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Softwaiz/gentlemail/tree/main/apps/mail) [![Install with Appflare](https://appflare.dev/badge.svg)](https://appflare.dev/install/gentlemail/)

**Website:** https://gentlemail.dev · **Deploy guide:** https://gentlemail.dev/docs/deploy/ · **Docs:** https://gentlemail.dev/docs · **[Changelog](CHANGELOG.md)**

- **Inbox and outbox**: a real webmail for people (conversations, search, attachments, spam folder, blocking) and a REST API for code.
- **Many domains, one deployment**: add domains and mailboxes in Admin, and choose which people can open which mailboxes.
- **Notifications**: new mail on your phone and computer (Web Push, no third-party service), with rules per mailbox, quiet hours and muted conversations.
- **Webhooks**: signed `message.received` and `message.sent` events with retries, to automate invoices, support alerts and more.
- **AI assistants (MCP)**: connect Claude, ChatGPT or Cursor by signing in; they search, read and answer mail in the mailboxes you tick, and ask before sending.
- **Your infrastructure**: mail is stored in your own D1 database and R2 bucket, and sent with Cloudflare Email Service.

<p align="center"><img src=".github/assets/inbox-light.png" alt="The GentleMail inbox: mailboxes and folders on the left, conversations as cards on the right"></p>

<table>
  <tr>
    <td width="60%"><img src=".github/assets/reply-light.png" alt="A conversation open beside the inbox, with the reply being written under it"></td>
    <td width="20%"><img src=".github/assets/phone-inbox-light.png" alt="The inbox on a phone"></td>
    <td width="20%"><img src=".github/assets/phone-conversation-dark.png" alt="A conversation on a phone, in dark mode"></td>
  </tr>
  <tr>
    <td align="center">Reading and answering</td>
    <td align="center" colspan="2">On a phone, light or dark</td>
  </tr>
  <tr>
    <td width="60%"><img src=".github/assets/admin-api-keys-dark.png" alt="Admin, API keys: each key with the mailboxes it can read, organize or send from"></td>
    <td width="20%" colspan="2"><img src=".github/assets/phone-menu-dark.png" alt="The menu on a phone: mailbox, folders, campaigns and admin"></td>
  </tr>
  <tr>
    <td align="center">API keys, per mailbox</td>
    <td align="center" colspan="2">Everything one tap away</td>
  </tr>
</table>

## Deploy your own

1. **Deploy.** To keep an instance, [clone this repository into your own](https://gentlemail.dev/docs/deploy/#a-clone-in-your-own-repository-recommended) and connect it to a Worker with **Root directory** `apps/mail`: a release is then one `git pull`.
   To try GentleMail, click **Deploy to Cloudflare** above: Cloudflare copies the app into a new repository on your GitHub account, creates the database and storage, asks for a one-time `SETUP_TOKEN`, then builds and deploys. That copy doesn't follow our releases; [updating it](https://gentlemail.dev/docs/updating/) takes more steps.
   If you use [Appflare](https://appflare.dev), click **Install with Appflare** above: it installs a packaged GentleMail release into your account with no repository, creates the admin account from the install form, routes a domain's mail to it, and updates it from Appflare.
2. **Claim it.** Open `/setup` on your new Worker and create the admin account (with Appflare, the install form already did).
3. **Connect a domain.** Add it in **Admin → Domains** and run the three commands it shows.
4. **Create mailboxes and users**, then send yourself a test message.

You need a Cloudflare account on Workers Paid and a domain whose DNS is on Cloudflare. The full guide (every step, configuration, an end-to-end test, updating and troubleshooting) is in **[apps/mail/README.md](apps/mail/README.md)**.

## No Cloudflare API token
GentleMail never asks for a Cloudflare API token or account ID: it reaches D1, R2 and Email Service through Worker bindings. [More on why](apps/mail/README.md#gentlemail).

## What it contacts
Your mail stays in your account. Once a day GentleMail reads the list of releases on gentlemail.dev to tell admins about new versions (nothing about your instance is sent, and you can turn it off in **Admin → Updates**). Apart from that it contacts only what you set up: your webhooks, Google if you enable Google login, your optional campaign delivery service, and Cloudflare's public DNS when you check a domain. [The full list](https://gentlemail.dev/docs/deploy/#what-gentlemail-contacts).

## Repository
A small [pnpm workspace](https://pnpm.io/workspaces) monorepo with one app today.

```
.
├── apps/
│   ├── mail/              the app: webmail, REST API and webhooks (one Cloudflare Worker)
│   └── docs/              the documentation site, served at gentlemail.dev/docs (Astro Starlight)
├── packages/
│   └── sdk/               the JavaScript SDK, published to npm as `gentlemail`
├── package.json           workspace scripts
├── pnpm-lock.yaml
└── pnpm-workspace.yaml
```

`apps/mail` is the folder the Deploy button copies and the **Root directory** for Workers Builds. It has its own `package.json`, `wrangler.jsonc` and migrations. Its README has the [tech stack](apps/mail/README.md#tech-stack) (Workers, RedwoodSDK, D1 with plain SQL and **no ORM**, R2, Email Service), [database and migration commands](apps/mail/README.md#database-and-migrations), a [file-by-file layout](apps/mail/README.md#layout) and every [script](apps/mail/README.md#scripts).

### Commands
From the repository root:
```sh
pnpm install
pnpm dev:mail                                    # local dev server, http://localhost:5173
pnpm --filter @emails/mail db:migrate:local      # apply migrations to the local database
pnpm types                                       # type-check
```
The lockfile is the workspace's `pnpm-lock.yaml`, so pnpm is the tool for this repository. Inside `apps/mail`, the everyday scripts (`dev`, `build`, `deploy`, `db:migrate:*`) also run with npm; `check` and `release` call pnpm.

## Fork it

Missing something your product needs, like a mailboxes API, forwarding, or delivery to Telegram? Fork it and add it: mail comes in through `apps/mail/src/lib/inbound.ts` and goes out through `apps/mail/src/lib/outbound.ts`. Issues, discussions and pull requests are welcome.

## Contributing

Bug fixes are welcome as pull requests; a new feature starts as a [Feature proposal](https://github.com/Softwaiz/gentlemail/issues/new?template=feature_proposal.yml), agreed before it's built. Every change comes with tests, and access is always tested. [CONTRIBUTING.md](CONTRIBUTING.md) has the setup and what a pull request needs; security problems go to [SECURITY.md](SECURITY.md), never a public issue. Questions: [Discord](https://discord.gg/ZBbky2Nb6) or [Discussions](https://github.com/Softwaiz/gentlemail/discussions).

## Star History

[![Star History Chart](https://api.star-history.com/chart?repos=softwaiz/gentlemail&type=date&legend=top-left)](https://www.star-history.com/?repos=softwaiz%2Fgentlemail&type=date&legend=top-left)

## License

[MIT](LICENSE) © Softwaiz
