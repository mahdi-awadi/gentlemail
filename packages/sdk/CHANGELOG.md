# Changelog: gentlemail (SDK)

The SDK's own versions, released independently of the GentleMail app. Released with a tag `sdk-vX.Y.Z`, which publishes to npm.

## Unreleased

- Updated the README to describe the optional campaign delivery service. No SDK API changes.

## 0.2.1 (2026-12-07)

### Added
- `verifyWebhook()` types the `campaign.replied` event (GentleMail 0.11.0 and later): `data` has the `campaign`, the `subscriber` who replied and the reply's `message`, as `CampaignReply`. ([#91](https://github.com/Softwaiz/gentlemail/pull/91))

### Changed
- The README says what the SDK covers and what it doesn't (campaigns are written and sent in GentleMail; the SDK keeps their lists up to date and hears their replies), with an example per task, and the package's description and keywords say what it does, so it can be found. ([#91](https://github.com/Softwaiz/gentlemail/pull/91))

## 0.2.0 (2026-12-07)

### Added
- Lists and subscribers, with a key that has the Lists permission (GentleMail 0.11.0 and later): `lists.list()`, `lists.get()`, `subscribers.list()`, `subscribers.add()`, `subscribers.addMany()` (up to 100), `subscribers.get()`, `subscribers.update()` and `subscribers.unsubscribe()`, with their types. `verifyWebhook()` types the `subscriber.subscribed` and `subscriber.unsubscribed` events. ([#67](https://github.com/Softwaiz/gentlemail/pull/67))

### Changed
- `Permission` includes `"organize"`, which `messages.update()` needs from GentleMail 0.6.1 on. Give your key Organize on the mailboxes it marks or moves ([#30](https://github.com/Softwaiz/gentlemail/pull/30)).

## 0.1.0 (2026-11-17)

### Added
- `GentleMail` client: `send()`, `mailboxes.list()`, `messages.list()`, `messages.get()`, `messages.update()`, `messages.reply()` and `attachments.download()`. Attachments can be passed as bytes or base64.
- `verifyWebhook()`: checks a delivery's signature and age, from a `Request` or a raw body with headers, and returns the typed event (`message.received`, `message.sent`, `ping`).
- `GentleMailError` (status and code) and `WebhookVerificationError` (reason).
- Types for every API and webhook shape. Works with GentleMail 0.3.0 and later.
