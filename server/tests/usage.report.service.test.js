import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";

import Queue from "../src/models/Queue.js";
import QueueEntry from "../src/models/QueueEntry.js";
import Service from "../src/models/Service.js";
import UserCredentials from "../src/models/UserCredentials.js";
import UserProfile from "../src/models/UserProfile.js";
import { parseReportFilters } from "../src/modules/reports/reportFilters.service.js";
import {
  buildUsageReport,
  summarizeUsage,
} from "../src/modules/reports/usage.report.service.js";
import {
  HISTORY_DAYS,
  HISTORY_USERS,
  planHistory,
  seedHistory,
} from "../src/seed/demoHistory.js";

// ---------- in-memory database ----------

let memoryServer = null;

beforeAll(async () => {
  let uri = process.env.TEST_MONGODB_URI;
  if (!uri) {
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri();
  }

  await mongoose.connect(uri, {
    dbName: `queuesmart_test_${randomUUID().slice(0, 8)}`,
  });

  await Promise.all(
    [Queue, QueueEntry, Service, UserCredentials, UserProfile].map((m) =>
      m.init(),
    ),
  );
}, 60_000);

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
  }
});

afterEach(async () => {
  const collections = Object.values(mongoose.connection.collections);
  await Promise.all(collections.map((c) => c.deleteMany({})));
});

// ---------- fixtures and helpers ----------

let user;
let reset;
let wifi;

async function makeService(name) {
  const service = await Service.create({
    name,
    description: `${name} help.`,
    expectedDuration: 10,
    priority: "high",
  });
  const queue = await Queue.create({ serviceId: service._id });
  return { service, queue };
}

beforeEach(async () => {
  user = await UserCredentials.create({
    email: "student@uh.edu",
    passwordHash: "test-hash",
    role: "user",
  });
  reset = await makeService("Password Reset");
  wifi = await makeService("Wi-Fi Help");
});

let ticketCount = 0;

// joinedAt is "YYYY-MM-DDTHH:MM", wait is minutes until finishedAt.
async function addEntry(target, joined, status, wait = null) {
  ticketCount += 1;
  const joinedAt = new Date(`${joined}:00Z`);
  return QueueEntry.create({
    queueId: target.queue._id,
    serviceId: target.service._id,
    serviceName: target.service.name,
    userId: user._id,
    userEmail: user.email,
    ticketNumber: `T-${ticketCount}`,
    title: "Help",
    description: "Help please.",
    priority: "high",
    status,
    joinedAt,
    finishedAt:
      wait === null ? null : new Date(joinedAt.getTime() + wait * 60_000),
  });
}

function filters(query) {
  const parsed = parseReportFilters(query);
  expect(parsed.success).toBe(true);
  return parsed.filters;
}

function summaryOf(report) {
  return Object.fromEntries(report.summary.map((s) => [s.label, s.value]));
}

// ---------- usage report ----------

describe("Usage report", () => {
  test("has the agreed columns", async () => {
    const report = await buildUsageReport();

    expect(report.columns.map((c) => c.key)).toEqual([
      "date",
      "joined",
      "served",
      "canceled",
      "averageWait",
    ]);
  });

  test("an empty range has no rows and empty totals", async () => {
    await addEntry(reset, "2026-11-02T15:00", "served", 10);

    const report = await buildUsageReport(
      filters({ from: "2026-12-01", to: "2026-12-02" }),
    );

    expect(report.rows).toEqual([]);
    expect(summaryOf(report)).toEqual({
      "Total served": 0,
      "Total canceled": 0,
      "Average wait (min)": null,
      "Longest wait (min)": null,
    });
  });

  test("makes one row per day, oldest first", async () => {
    await addEntry(reset, "2026-11-03T15:00", "served", 10);
    await addEntry(reset, "2026-11-02T15:00", "served", 20);
    await addEntry(wifi, "2026-11-02T16:00", "canceled", 5);
    await addEntry(reset, "2026-11-02T17:00", "waiting");

    const report = await buildUsageReport();

    expect(report.rows).toEqual([
      {
        date: "2026-11-02",
        joined: 3,
        served: 1,
        canceled: 1,
        averageWait: 20,
      },
      {
        date: "2026-11-03",
        joined: 1,
        served: 1,
        canceled: 0,
        averageWait: 10,
      },
    ]);
  });

  test("only served entries count toward wait times", async () => {
    await addEntry(reset, "2026-11-02T15:00", "served", 10);
    await addEntry(reset, "2026-11-02T15:10", "served", 25);
    // Canceled after a long time; this is not a wait for service.
    await addEntry(reset, "2026-11-02T15:20", "canceled", 90);

    const report = await buildUsageReport();

    expect(report.rows[0].averageWait).toBe(17.5);
    expect(summaryOf(report)).toEqual({
      "Total served": 2,
      "Total canceled": 1,
      "Average wait (min)": 17.5,
      "Longest wait (min)": 25,
    });
  });

  test("averages over the whole range, not the average of daily averages", async () => {
    await addEntry(reset, "2026-11-02T15:00", "served", 10);
    await addEntry(reset, "2026-11-03T15:00", "served", 20);
    await addEntry(reset, "2026-11-03T16:00", "served", 30);

    const report = await buildUsageReport();

    // (10 + 20 + 30) / 3 = 20, not (10 + 25) / 2 = 17.5
    expect(summaryOf(report)["Average wait (min)"]).toBe(20);
  });

  test("a day with only canceled entries has no average wait", async () => {
    await addEntry(reset, "2026-11-02T15:00", "canceled", 5);

    const report = await buildUsageReport();

    expect(report.rows[0]).toMatchObject({ canceled: 1, averageWait: null });
  });

  test("rounds waits to one decimal place", async () => {
    await addEntry(reset, "2026-11-02T15:00", "served", 10);
    await addEntry(reset, "2026-11-02T15:05", "served", 10);
    await addEntry(reset, "2026-11-02T15:10", "served", 11);

    const report = await buildUsageReport();

    expect(report.rows[0].averageWait).toBe(10.3);
  });

  test("filters by date range and service", async () => {
    await addEntry(reset, "2026-11-01T15:00", "served", 10);
    await addEntry(reset, "2026-11-02T15:00", "served", 10);
    await addEntry(wifi, "2026-11-02T15:00", "served", 40);
    await addEntry(reset, "2026-11-04T15:00", "served", 10);

    const report = await buildUsageReport(
      filters({
        from: "2026-11-02",
        to: "2026-11-03",
        serviceId: String(reset.service._id),
      }),
    );

    expect(report.rows).toEqual([
      {
        date: "2026-11-02",
        joined: 1,
        served: 1,
        canceled: 0,
        averageWait: 10,
      },
    ]);
  });

  test("groups by UTC day, the same day the date filter uses", () => {
    const { rows } = summarizeUsage([
      { status: "waiting", joinedAt: new Date("2026-11-02T23:59:00Z") },
      { status: "waiting", joinedAt: new Date("2026-11-03T00:01:00Z") },
    ]);

    expect(rows.map((r) => r.date)).toEqual(["2026-11-02", "2026-11-03"]);
  });
});

// ---------- demo history script ----------

describe("Demo history", () => {
  const NOW = new Date("2026-12-04T18:00:00Z");

  test("adds weeks of finished entries, all in the past", async () => {
    const added = await seedHistory(NOW);

    expect(added.entries).toBeGreaterThan(30);
    expect(added.entries).toBe(planHistory(NOW).length);

    const entries = await QueueEntry.find().lean();
    expect(entries).toHaveLength(added.entries);
    expect(entries.every((e) => e.status !== "waiting")).toBe(true);
    expect(entries.every((e) => e.finishedAt < NOW)).toBe(true);
    expect(entries.every((e) => e.finishedAt > e.joinedAt)).toBe(true);

    const days = new Set(
      entries.map((e) => e.joinedAt.toISOString().slice(0, 10)),
    );
    expect(days.size).toBeGreaterThanOrEqual(14);
    const oldest = Math.min(...entries.map((e) => e.joinedAt.getTime()));
    expect(NOW - oldest).toBeLessThanOrEqual((HISTORY_DAYS + 1) * 86_400_000);
  });

  test("creates the history users", async () => {
    const added = await seedHistory(NOW);

    // student@uh.edu already comes from the main seed.
    expect(added.users).toBe(HISTORY_USERS.length - 1);
    for (const person of HISTORY_USERS) {
      expect(await UserCredentials.exists({ email: person.email })).toBeTruthy();
    }
  });

  test("running it twice adds nothing the second time", async () => {
    const first = await seedHistory(NOW);
    const count = await QueueEntry.countDocuments();

    // Even on a later day, the same tickets are recognized.
    const second = await seedHistory(new Date("2026-12-06T18:00:00Z"));

    expect(first.entries).toBeGreaterThan(0);
    expect(second).toEqual({ users: 0, entries: 0 });
    expect(await QueueEntry.countDocuments()).toBe(count);
  });

  test("does not touch ticket counters or live queues", async () => {
    await seedHistory(NOW);

    const queues = await Queue.find().lean();
    expect(queues.every((q) => q.ticketCounter === 0)).toBe(true);
  });

  test("the usage report shows the history", async () => {
    await seedHistory(NOW);

    const report = await buildUsageReport();
    const summary = summaryOf(report);

    expect(report.rows.length).toBeGreaterThanOrEqual(14);
    expect(summary["Total served"]).toBeGreaterThan(0);
    expect(summary["Average wait (min)"]).toBeGreaterThan(0);
  });
});
