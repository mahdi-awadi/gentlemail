import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { type BlockedRow, DoNotSendView } from "./campaign-settings-views";
const at = Date.UTC(2026, 11, 4, 9, 30);
export default { title: "Campaigns/Settings", component: DoNotSendView } satisfies Meta<typeof DoNotSendView>;
const rows: BlockedRow[] = [
  { email: "gone@example.org", reason: "bounce", detail: "smtp; 550 5.1.1 user unknown", created_at: at },
  { email: "angry@example.net", reason: "complaint", detail: "abuse", created_at: at - 86400e3 },
  { email: "asked@example.com", reason: "manual", detail: "Asked us by phone", created_at: at - 3 * 86400e3 },
];

/** Do not send: address, reason, when and detail, with a round red button to remove each. */
export const DoNotSend: StoryObj<typeof DoNotSendView> = {
  render: (args) => <DoNotSendView {...args} />,
  args: { rows, total: 3, q: "", page: 1, pages: 1 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Bounced")).toBeVisible();
    await expect(canvas.getByText("Complained")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Remove gone@example.org" })).toBeVisible();
  },
};

/** Searched, on page 2 of 3. */
export const DoNotSendPaged: StoryObj<typeof DoNotSendView> = {
  render: (args) => <DoNotSendView {...args} />,
  args: { rows: rows.slice(0, 1), total: 120, q: "example", page: 2, pages: 3 },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("link", { name: "Page 2" })).toHaveAttribute("aria-current", "page");
  },
};

/** Nobody on the list yet. */
export const DoNotSendEmpty: StoryObj<typeof DoNotSendView> = {
  render: (args) => <DoNotSendView {...args} />,
  args: { rows: [], total: 0, q: "", page: 1, pages: 1 },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText("Nobody is on the list.")).toBeVisible();
  },
};
