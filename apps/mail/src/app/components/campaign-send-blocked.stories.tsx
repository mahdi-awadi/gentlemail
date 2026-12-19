import type { Meta, StoryObj } from "@storybook/react-vite";
import { SendBlocked } from "./campaign-send-blocked";

/* Send… while a draft can't go: it says what's missing instead of doing nothing. */

const meta = {
  title: "Campaigns/Send blocked",
  component: SendBlocked,
  parameters: { layout: "centered" },
  args: {
    reasons: [
      { problem: "no_lists", text: "Choose at least one list." },
      { problem: "no_sender", text: "Choose who it's from: a sender on an active domain." },
      { problem: "no_postal_address", text: "An admin adds your postal address in Campaigns → Settings → Sending: every campaign shows it." },
    ],
  },
} satisfies Meta<typeof SendBlocked>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Click it: the list opens, each fixable item linked to its field. */
export const Missing: Story = {};

/** Only a list is missing. */
export const OnlyLists: Story = { args: { reasons: [{ problem: "no_lists", text: "Choose at least one list." }] } };
