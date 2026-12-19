"use server";

import { serverAction } from "rwsdk/worker";
import { type ActionResult, adminOnly, fail, ok, text } from "@/app/actions/guards";
import { block, isBlocked, unblock } from "@/lib/do-not-send";
import { normalizeEmail } from "@/lib/lists";
import { isEmail } from "@/lib/util";
import { t } from "@lingui/core/macro";

export const blockAddressAction = serverAction([
  adminOnly,
  async (form: FormData): Promise<ActionResult> => {
    const email = normalizeEmail(text(form, "email"));
    if (!isEmail(email)) return fail(t({ id: "do_not_send.bad_email", message: "Enter an email address." }));
    if (await isBlocked(email)) return fail(t({ id: "do_not_send.already", message: "This address is already on the list." }));
    await block(email, "manual", text(form, "detail"));
    return ok(t({ id: "do_not_send.added", message: "Nothing will be sent to this address." }));
  },
]);

/** Takes an address off the do-not-send list. It stays bounced on the lists it was on. */
export const unblockAddressAction = serverAction([
  adminOnly,
  async (email: string): Promise<ActionResult> => {
    await unblock(String(email));
    return ok(t({ id: "do_not_send.removed", message: "Removed from the do-not-send list." }));
  },
]);
