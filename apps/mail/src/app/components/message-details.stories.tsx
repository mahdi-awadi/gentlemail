import type { Meta, StoryObj } from "@storybook/react-vite";
import { MessageDetailsView, type MessageDetails } from "./message-details";

const d: MessageDetails = {
  from: "Northwind Billing <billing@northwind.example>",
  replyTo: "support@northwind.example",
  to: "sales@example.test",
  cc: "",
  bcc: "",
  date: "10 Dec 2026, 15:58",
  subject: "Invoice INV-2026-0113",
  messageId: "<inv-0113@northwind.example>",
  size: "48 KB",
  incoming: true,
  checks: [
    { check: "spf", result: "pass", domain: "northwind.example" },
    { check: "dkim", result: "pass", domain: "northwind.example" },
    { check: "dmarc", result: "pass", domain: "northwind.example" },
  ],
  headers: [
    { name: "Received", value: "from mail.northwind.example by cloudflare-email.net" },
    { name: "Subject", value: "Invoice INV-2026-0113" },
  ],
  raw: "Subject: Invoice INV-2026-0113",
  cut: false,
};

const meta = { title: "App/Message details", component: MessageDetailsView, args: { id: "m1", d }, decorators: [(Story) => <div className="max-w-2xl bg-card p-6"><Story /></div>] } satisfies Meta<typeof MessageDetailsView>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Genuine: Story = {};
export const Suspicious: Story = {
  args: { d: { ...d, checks: [{ check: "spf", result: "fail", domain: "northwind.example" }, { check: "dkim", result: "none", domain: "" }, { check: "dmarc", result: "fail", domain: "northwind.example" }] } },
};
export const SentFromHere: Story = { args: { d: { ...d, incoming: false, replyTo: null, checks: null, headers: null } } };
