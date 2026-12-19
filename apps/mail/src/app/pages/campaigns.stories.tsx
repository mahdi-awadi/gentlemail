import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import type { CampaignEditorProps } from "@/app/components/campaign-editor";
import { type CampaignItem, type CampaignProgressProps, CampaignView, CampaignsView } from "./campaigns-views";

/* Campaigns: the list and the editor. Made-up people, lists and dates. */

const campaigns: CampaignItem[] = [
  { id: "c3", name: "December newsletter", subject: "What's new this month", status: "draft", lists: "Product updates", sent: 0, total: 0, date: "Dec 4" },
  { id: "c2", name: "Launch week", subject: "Introducing campaigns", status: "sending", lists: "Product updates, Beta testers", sent: 150, total: 1240, date: "Dec 2" },
  { id: "c1", name: "November newsletter", subject: "November in GentleMail", status: "done", lists: "Product updates", sent: 1198, total: 1198, date: "Nov 28" },
];

const templates = [
  { id: "newsletter", name: "Newsletter issue", description: "A greeting, a few stories and a sign-off." },
  { id: "announcement", name: "Announcement", description: "One piece of news, and where to see it." },
  { id: "invitation", name: "Invitation", description: "An event: what, when, where, and a button to say yes." },
];

const meta = {
  title: "Pages/Campaigns",
  component: CampaignsView,
  args: { campaigns, templates, page: 1, pages: 1 },
} satisfies Meta<typeof CampaignsView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Every campaign in a table: its subject, status, lists and how many were sent. */
export const AllCampaigns: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("link", { name: "December newsletter" })).toHaveAttribute("href", "/campaigns/c3");
    await expect(canvas.getByText("150 / 1,240")).toBeVisible();
  },
};

/** No campaign yet: the drawing, and New campaign, which asks for a name and what to start from. */
export const NoCampaigns: Story = {
  args: { campaigns: [] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("No campaigns yet.")).toBeVisible();
    await userEvent.click(canvas.getAllByRole("button", { name: /New campaign/ })[0]);
    const dialog = within(document.body).getByRole("dialog");
    await expect(within(dialog).getByRole("radio", { name: /Blank/ })).toBeChecked();
    await expect(within(dialog).getByRole("radio", { name: /Invitation/ })).toBeVisible();
  },
};

export const Phone: Story = { globals: { viewport: { value: "mobile1" } } };

const editor: CampaignEditorProps = {
  campaign: { id: "c3", name: "December newsletter", senderId: "s1", replyMailboxId: null, defaultLanguage: "en", headerImage: "", headerImageSrc: "", trackOpens: false, batchSize: null, intervalMinutes: null },
  versions: [
    { language: "en", subject: "What's new this month", preview: "Three things we think you'll like.", html: '<p>Hi {{first_name | "there"}},</p><p>Here\'s what happened this month.</p>', buttonLabel: "Read more", buttonUrl: "https://example.com/blog" },
    { language: "fr", subject: "Les nouveautés du mois", preview: "", html: '<p>Bonjour {{first_name | "à vous"}},</p>', buttonLabel: "", buttonUrl: "" },
  ],
  lists: [
    { id: "l1", name: "Product updates", subscribed: 1240 },
    { id: "l2", name: "Beta testers", subscribed: 86 },
  ],
  chosen: ["l1"],
  senders: [
    { value: "none", label: "None" },
    { value: "s1", label: "GentleMail updates <news@news.example.com>" },
  ],
  mailboxes: [
    { value: "none", label: "None" },
    { value: "mb1", label: "hello@example.com" },
    { value: "mb2", label: "support@example.com" },
  ],
  languages: [
    { value: "en", label: "English" },
    { value: "fr", label: "Français" },
  ],
  fields: [{ key: "company", label: "Company" }],
  recipients: 1240,
  onLists: 1240,
  listFields: {
    l1: [
      { key: "company", label: "Company", type: "text" },
      { key: "plan", label: "Plan", type: "text" },
      { key: "seats", label: "Seats", type: "number" },
    ],
  },
  conditions: [],
  people: [{ value: "p1", label: "Anna Diallo <anna@example.test>" }],
  pace: { batchSize: 50, intervalMinutes: 15, maxBatch: 100, minInterval: 1 },
  listName: "Product updates",
  senderName: "GentleMail updates",
  editable: true,
};

/** A draft: what's left before it can be sent, then the editor with its English and French versions. */
export const Editor: StoryObj<typeof CampaignView> = {
  render: (args) => <CampaignView {...args} />,
  args: { status: "draft", problems: ["no_reply", "no_postal_address"], editor },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Choose the mailbox replies go to.")).toBeVisible();
    await expect(canvas.getByText("1,240 people")).toBeVisible();
    await userEvent.click(canvas.getByRole("tab", { name: /Français/ }));
    await expect(canvas.getByDisplayValue("Les nouveautés du mois")).toBeVisible();
    // Opens are off unless turned on.
    await expect(canvas.getByRole("switch", { name: /Track opens/ })).not.toBeChecked();
  },
};

/** A segment: only people on Pro or Team plans with more than 5 seats, of everyone on the list. */
export const Segment: StoryObj<typeof CampaignView> = {
  render: (args) => <CampaignView {...args} />,
  args: {
    status: "draft",
    problems: [],
    editor: {
      ...editor,
      recipients: 312,
      onLists: 1240,
      conditions: [
        { field: "plan", op: "one_of", value: ["pro", "team"] },
        { field: "seats", op: "more", value: "5" },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("312 people")).toBeVisible();
    await expect(canvas.getByText("of 1,240 on these lists.")).toBeVisible();
    await expect(canvas.getAllByTestId("condition")).toHaveLength(2);
    await expect(canvas.getByDisplayValue("pro, team")).toBeVisible();
  },
};

/** A condition on a field the chosen lists don't have any more: shown struck through, ignored when sending. */
export const SegmentFieldGone: StoryObj<typeof CampaignView> = {
  render: (args) => <CampaignView {...args} />,
  args: { status: "draft", problems: [], editor: { ...editor, conditions: [{ field: "gender", op: "is", value: "female" }] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("This field isn't on these lists: remove this condition to send.", { exact: false })).toBeVisible();
  },
};

/** Everything set: ready to send. */
export const Ready: StoryObj<typeof CampaignView> = {
  render: (args) => <CampaignView {...args} />,
  args: {
    status: "draft",
    problems: [],
    editor: { ...editor, campaign: { ...editor.campaign, replyMailboxId: "mb1" } },
    send: { campaignId: "c3", recipients: 1240, pace: { batchSize: 50, intervalMinutes: 15 }, email: "ada@example.com" },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Ready to send.")).toBeVisible();
    await expect(canvas.getAllByRole("button", { name: /Send…/ })[0]).toBeEnabled();
  },
};

/** Send…: a test first, then when, then a last look at who and how fast. Back, Cancel and Next at each step. */
export const SendSteps: StoryObj<typeof CampaignView> = {
  render: (args) => <CampaignView {...args} />,
  args: { ...Ready.args, send: { ...Ready.args!.send!, defaultOpen: true } } as StoryObj<typeof CampaignView>["args"],
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(await body.findByDisplayValue("ada@example.com")).toBeVisible();
    await userEvent.click(body.getByRole("button", { name: "Next" }));
    await expect(await body.findByRole("radio", { name: "Now" })).toBeChecked();
    await userEvent.click(body.getByRole("button", { name: "Next" }));
    await expect(await body.findByRole("button", { name: "Send to 1,240 people" })).toBeVisible();
    await expect(body.getByText(/50 every 15 minutes/)).toBeVisible();
  },
};

const progress: CampaignProgressProps = {
  total: 1240,
  waiting: 1040,
  sent: 192,
  failed: 2,
  skipped: 3,
  unknown: 3,
  unsubscribed: 4,
  replies: 7,
  opened: null,
  languages: [
    { language: "en", label: "English", sent: 170, total: 1100 },
    { language: "fr", label: "Français", sent: 22, total: 135 },
  ],
  nextBatch: "Dec 5, 10:15",
  expectedEnd: "Dec 10, 14:30",
  startsAt: null,
  pace: { batchSize: 50, intervalMinutes: 15 },
  stopped: null,
  latestReplies: [
    { id: "m1", href: "/mb/mb1/thread/t1?f=inbox", who: "Anna Diallo", subject: "Re: What's new this month", date: "10:02" },
    { id: "m2", href: "/mb/mb1/thread/t2?f=inbox", who: "bob@example.com", subject: "Re: What's new this month", date: "09:47" },
  ],
};
const started = { ...editor, campaign: { ...editor.campaign, replyMailboxId: "mb1" }, editable: false };

/** Sending: how many went, what didn't and why, by language, the latest replies; Pause, and Cancel behind ⋮. */
export const Sending: StoryObj<typeof CampaignView> = {
  render: (args) => <CampaignView {...args} />,
  args: { status: "sending", problems: [], editor: started, progress },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("192 of 1,240 sent")).toBeVisible();
    await expect(canvas.getByRole("link", { name: /Anna Diallo/ })).toHaveAttribute("href", "/mb/mb1/thread/t1?f=inbox");
    await expect(canvas.getAllByRole("button", { name: /Pause/ })[0]).toBeVisible();
    // Opens weren't recorded: nothing about them.
    await expect(canvas.queryByText("Opened")).toBeNull();
  },
};

/** A campaign that records opens: how many opened, the rate of those sent, and why it's approximate. */
export const WithOpens: StoryObj<typeof CampaignView> = {
  render: (args) => <CampaignView {...args} />,
  args: { status: "done", problems: [], editor: { ...started, campaign: { ...started.campaign, trackOpens: true } }, progress: { ...progress, waiting: 0, sent: 1232, opened: 517, nextBatch: null, expectedEnd: null } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Opened")).toBeVisible();
    await expect(canvas.getByText("42% of sent")).toBeVisible();
    await expect(canvas.getByText(/Opens are approximate/)).toBeVisible();
  },
};

/** Stopped by itself: why, and Resume. */
export const Stopped: StoryObj<typeof CampaignView> = {
  render: (args) => <CampaignView {...args} />,
  args: { status: "paused", problems: [], editor: started, progress: { ...progress, stopped: "not_connected", nextBatch: null } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("alert")).toHaveTextContent(/Campaign delivery/);
    await expect(canvas.getAllByRole("button", { name: /Resume/ })[0]).toBeVisible();
  },
};

/** Done: everything accounted for. */
export const Done: StoryObj<typeof CampaignView> = {
  render: (args) => <CampaignView {...args} />,
  args: { status: "done", problems: [], editor: started, progress: { ...progress, waiting: 0, sent: 1232, nextBatch: null, expectedEnd: null } },
};
