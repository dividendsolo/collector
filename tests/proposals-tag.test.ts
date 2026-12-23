import { describe, expect, it } from "vitest";
import { NAV } from "@/components/app";
import { type FollowUpProposal, proposalsForYou } from "@/lib/priority";
import { PROPOSAL_STATUSES } from "@/lib/proposals";

const proposal = (over: Partial<FollowUpProposal> = {}): FollowUpProposal => ({
  id: "a",
  client: "Ada",
  status: "draft",
  sent_at: null,
  ...over,
});
const TODAY = "2026-12-23";

describe("the Proposals item counts what waits on you (the owner, 2026-12-23)", () => {
  it("counts every draft", () => {
    expect(proposalsForYou([proposal(), proposal({ id: "b" })], [], TODAY)).toBe(2);
  });

  it("counts a sent one once it is time to follow up", () => {
    expect(proposalsForYou([proposal({ status: "pending", sent_at: "2026-12-19" })], [], TODAY)).toBe(1);
    expect(proposalsForYou([proposal({ status: "pending", sent_at: "2026-12-20" })], [], TODAY)).toBe(0);
  });

  it("drops a follow-up you acknowledged", () => {
    const sent = proposal({ status: "pending", sent_at: "2026-12-01" });
    expect(proposalsForYou([sent], ["proposal|a|follow-up"], TODAY)).toBe(0);
  });

  it("leaves out the ones that wait on the client or are decided", () => {
    const rest = PROPOSAL_STATUSES.filter((status) => status !== "draft" && status !== "pending");
    expect(
      proposalsForYou(
        rest.map((status) => proposal({ status, sent_at: "2026-12-01" })),
        [],
        TODAY,
      ),
    ).toBe(0);
  });

  it("puts the tag on the Proposals item", () => {
    expect(NAV.find((n) => n.page === "proposals")?.tag).toBe("proposals");
  });
});
