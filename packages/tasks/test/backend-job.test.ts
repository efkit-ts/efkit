import { backendJob } from "@efkit/tasks";
import { describe, expect, it } from "vitest";

describe("backendJob", () => {
  it("reads a manual job back into its task name and input", () => {
    expect(backendJob("ns", "efkit-task-8-refund-4", { orderId: 4 })).toEqual({
      kind: "task",
      name: "refund-4",
      input: { orderId: 4 },
    });
    // The length keeps `a-b` and `a` apart.
    expect(backendJob("ns", "efkit-task-3-a-b", 1)).toEqual({
      kind: "task",
      name: "a-b",
      input: 1,
    });
  });

  it("reads a declared schedule and a runtime schedule by their ids", () => {
    expect(backendJob("ns", "efkit-schedule-2-ns-12-daily-report", undefined)).toEqual({
      kind: "schedule",
      id: "daily-report",
    });
    expect(
      backendJob("efkit-billing", "efkit-scheduled-13-efkit-billing-5-water", {
        task: "pay-bill",
        input: { accountId: "me" },
      }),
    ).toEqual({ kind: "task", name: "pay-bill", input: { accountId: "me" } });
  });

  it("rejects any name this adapter did not write", () => {
    const unknown = [
      "email",
      "efkit-task-refund",
      "efkit-task-99-refund",
      "efkit-task-7-refund-4",
      "efkit-schedule-2-other-12-daily-report",
    ];
    for (const name of unknown) {
      expect(() => backendJob("ns", name, {})).toThrow(/Unknown task job/);
    }
    expect(() => backendJob("ns", "efkit-scheduled-2-ns-1-x", { taskId: "order" })).toThrow(
      /carries no task/,
    );
  });
});
