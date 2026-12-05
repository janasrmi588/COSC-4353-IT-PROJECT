import { beforeEach, describe, expect, test, vi } from "vitest";

import QueueEntry from "../src/models/QueueEntry.js";
import UserCredentials from "../src/models/UserCredentials.js";
import UserProfile from "../src/models/UserProfile.js";
import { buildUsersReport } from "../src/modules/reports/users.report.service.js";

// Stands in for a Mongoose query such as find().select().sort().lean().
function query(result) {
  const chain = {
    select: () => chain,
    sort: () => chain,
    lean: () => Promise.resolve(result),
  };
  return chain;
}

const users = [
  { _id: "u1", email: "ana@uh.edu" },
  { _id: "u2", email: "ben@uh.edu" },
];

const served = {
  userId: "u1",
  userEmail: "ana@uh.edu",
  serviceName: "Password Reset",
  ticketNumber: "A-1",
  title: "Locked out",
  status: "served",
  joinedAt: new Date("2026-11-01T10:00:00.000Z"),
  finishedAt: new Date("2026-11-01T10:15:00.000Z"),
};

function stub(entries) {
  vi.spyOn(UserCredentials, "find").mockReturnValue(query(users));
  vi.spyOn(UserProfile, "find").mockReturnValue(
    query([{ userId: "u1", displayName: "Ana Diaz" }]),
  );
  return vi.spyOn(QueueEntry, "find").mockReturnValue(query(entries));
}

function total(report, label) {
  return report.summary.find((item) => item.label === label).value;
}

describe("Users report", () => {
  beforeEach(() => vi.restoreAllMocks());

  test("lists each visit with the user's name and wait time", async () => {
    stub([served]);
    const report = await buildUsersReport();

    expect(report.rows[0]).toEqual({
      name: "Ana Diaz",
      email: "ana@uh.edu",
      service: "Password Reset",
      ticket: "A-1",
      title: "Locked out",
      status: "served",
      joinedAt: "2026-11-01T10:00:00.000Z",
      finishedAt: "2026-11-01T10:15:00.000Z",
      waitMinutes: 15,
    });
    expect(Object.keys(report.rows[0])).toEqual(report.columns.map((c) => c.key));
  });

  test("includes users with no history when unfiltered", async () => {
    stub([served]);
    const report = await buildUsersReport();

    expect(report.rows[1]).toMatchObject({ email: "ben@uh.edu", name: null, status: "No history" });
    expect(total(report, "Users listed")).toBe(2);
    expect(total(report, "Queue visits")).toBe(1);
    expect(total(report, "Served")).toBe(1);
  });

  test("leaves them out when filtering, and passes the filter to the query", async () => {
    const find = stub([served]);
    const from = new Date("2026-11-01T00:00:00.000Z");
    const report = await buildUsersReport({ from });

    expect(find).toHaveBeenCalledWith({ joinedAt: { $gte: from } });
    expect(report.rows).toHaveLength(1);
    expect(total(report, "Users listed")).toBe(1);
  });

  test("keeps visits from an account that no longer exists", async () => {
    stub([{ ...served, userId: "gone", userEmail: "old@uh.edu", status: "waiting", finishedAt: null }]);
    const report = await buildUsersReport({ serviceId: "s1" });

    expect(report.rows).toEqual([
      expect.objectContaining({ email: "old@uh.edu", finishedAt: null, waitMinutes: null }),
    ]);
    expect(total(report, "Waiting")).toBe(1);
  });
});
