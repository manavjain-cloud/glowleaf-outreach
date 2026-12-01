import { describe, expect, it } from "vitest";
import { extractFeeCandidates, feeAppearsInText, formatFee, formatFeeWithCurrency } from "@/server/rules/fees";
import { detectOptOut, stripQuotedReply } from "@/server/rules/optout";
import { sanitizeClassification } from "@/server/ai/schema";
import { cls } from "../helpers/classification";

describe("fee parsing", () => {
  it.each([
    ["My fee is 12,000.", [12000]],
    ["Can you do 16k?", [16000]],
    ["₹14,000 works", [14000]],
    ["1,20,000 for the package", [120000]],
    ["1.2 lakh", [120000]],
    ["1 Reel and 2 Stories by 15 December 2026", []],
    ["Rs. 9500 is my rate", [9500]],
  ])("%s", (text, expected) => {
    expect(extractFeeCandidates(text)).toEqual(expected);
  });
  it("guards against hallucinated fees", () => {
    expect(feeAppearsInText(12000, "Happy at 12k")).toBe(true);
    expect(feeAppearsInText(20000, "Happy at 12k")).toBe(false);
  });
  it("formats without currency symbols", () => {
    expect(formatFee(12000)).toBe("12000");
    expect(formatFee(12000.5)).toBe("12000.50");
    expect(formatFeeWithCurrency(10000, "INR")).toBe("10000 INR");
    expect(formatFeeWithCurrency(10000, null)).toBe("10000");
  });
});

describe("deterministic opt-out detector", () => {
  it.each([
    "Please stop emailing me.",
    "unsubscribe",
    "Don't email me again",
    "Remove me from your list",
    "No more emails please",
    "Please opt me out",
  ])("detects: %s", (t) => expect(detectOptOut(t).optOut).toBe(true));
  it.each(["Yes, sounds good.", "My fee is 12,000.", "Could you explain what the deliverables include?", "I'd love to collaborate"])(
    "ignores: %s",
    (t) => expect(detectOptOut(t).optOut).toBe(false),
  );
});

describe("quoted reply stripping", () => {
  it("drops quoted history", () => {
    const text = "Yes, happy to proceed.\n\nOn Mon, 1 Dec 2026 at 10:00, Glowleaf <team@glowleaf.test> wrote:\n> Proposed collaboration fee: 10000";
    expect(stripQuotedReply(text)).toBe("Yes, happy to proceed.");
  });
});

describe("classification sanitiser", () => {
  it("discards a fee the email never mentions", () => {
    const { value, notes } = sanitizeClassification(cls({ requested_fee: 20000, explicit_fee_commitment: true }), "Yes I'm in at 12k");
    expect(value.requested_fee).toBeNull();
    expect(value.explicit_fee_commitment).toBe(false);
    expect(notes.length).toBe(1);
  });
  it("keeps a fee that is present", () => {
    expect(sanitizeClassification(cls({ requested_fee: 12000 }), "My fee is 12,000").value.requested_fee).toBe(12000);
  });
});

describe("GitHub OIDC tick auth", () => {
  it("rejects anything that is not a GitHub-signed token", async () => {
    const { verifyGithubTickToken } = await import("@/server/auth/github-oidc");
    expect(await verifyGithubTickToken("not-a-jwt")).toBe(false);
    expect(await verifyGithubTickToken("eyJhbGciOiJIUzI1NiJ9.eyJyZXBvc2l0b3J5IjoieCJ9.c2ln")).toBe(false);
  });
});
