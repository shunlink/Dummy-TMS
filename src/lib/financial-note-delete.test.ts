import { describe, expect, it } from "vitest";
import {
  financialNoteDeleteBlockReason,
  financialNoteDeleteBlockedMessage,
  FINANCIAL_NOTE_DELETE_BLOCKED,
} from "./financial-note-delete";

describe("financialNoteDeleteBlockReason", () => {
  it("allows delete for draft notes", () => {
    expect(
      financialNoteDeleteBlockReason({ status: "DRAFT", subledgerAppliedAt: null })
    ).toBeNull();
  });

  it("blocks issued notes", () => {
    expect(
      financialNoteDeleteBlockReason({ status: "ISSUED", subledgerAppliedAt: null })
    ).toBe("ISSUED");
  });

  it("allows reversed notes after subledger apply", () => {
    expect(
      financialNoteDeleteBlockReason({
        status: "REVERSED",
        subledgerAppliedAt: new Date(),
      })
    ).toBeNull();
  });

  it("blocks approved notes that touched subledger", () => {
    expect(
      financialNoteDeleteBlockReason({
        status: "APPROVED",
        subledgerAppliedAt: new Date(),
      })
    ).toBe("SUBLEDGER_APPLIED");
  });
});

describe("financialNoteDeleteBlockedMessage", () => {
  it("returns copy for issued", () => {
    expect(financialNoteDeleteBlockedMessage("ISSUED")).toBe(FINANCIAL_NOTE_DELETE_BLOCKED.ISSUED);
  });
});