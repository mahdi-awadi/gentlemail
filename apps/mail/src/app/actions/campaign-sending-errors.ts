import { t } from "@lingui/core/macro";

/** A mailbox's own address, for someone who can't open that mailbox: choosing it, testing with it and sending from it. */
export const senderNotYours = () =>
  t({ id: "campaigns.sender_not_yours", message: "This sender is a mailbox you can't open. Choose another, or ask an admin to share it under Admin → Mailboxes." });
