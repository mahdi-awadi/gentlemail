import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { AdminMailboxTabs, MailboxAccessView, MailboxDetailsView, MailboxSignatureView } from "./admin-mailbox-views";

/* Admin → Mailboxes → Manage: the tabs. Made-up people. */

const meta = {
  title: "Admin/Mailbox",
  component: AdminMailboxTabs,
  args: { id: "b1", tab: "details", members: 2 },
  decorators: [(Story) => <div className="max-w-3xl p-6"><Story /></div>],
} satisfies Meta<typeof AdminMailboxTabs>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Details: Story = {
  render: (args) => (
    <>
      <AdminMailboxTabs {...args} />
      <MailboxDetailsView id="b1" address="sales@example.com" name="Sales" active />
    </>
  ),
  play: async ({ canvasElement }) => {
    const c = within(canvasElement);
    await expect(c.getByRole("link", { name: "Details" })).toHaveAttribute("aria-current", "page");
    await userEvent.click(c.getByRole("button", { name: "Delete sales@example.com" }));
    const dialog = within(await within(canvasElement.ownerDocument.body).findByRole("alertdialog"));
    await expect(dialog.queryByRole("checkbox")).toBeNull();
  },
};
export const Signature: Story = {
  args: { tab: "signature" },
  render: (args) => (
    <>
      <AdminMailboxTabs {...args} />
      <MailboxSignatureView id="b1" look={{ html: "", text: "Rita\nSales, Example", line: true, logo: null }} />
    </>
  ),
};
export const Access: Story = {
  args: { tab: "access" },
  render: (args) => (
    <>
      <AdminMailboxTabs {...args} />
      <MailboxAccessView
        id="b1"
        users={[
          { id: "u1", name: "Rita Reviewer", email: "rita@example.com", role: "admin", member: 0 },
          { id: "u2", name: "Malik Member", email: "malik@example.com", role: "member", member: 1 },
          { id: "u3", name: "Nora New", email: "nora@example.com", role: "member", member: 0 },
        ]}
      />
    </>
  ),
};
/** On a phone the tabs scroll sideways, and the open one is brought into view. */
export const PhoneLastTab: Story = { args: { tab: "access" }, decorators: [(Story) => <div className="w-[260px] overflow-hidden"><Story /></div>] };
