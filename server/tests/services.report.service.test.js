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
import { toCsv } from "../src/modules/reports/csv.service.js";
import { parseReportFilters } from "../src/modules/reports/reportFilters.service.js";
import { buildServicesReport } from "../src/modules/reports/services.report.service.js";
import { deleteService } from "../src/modules/services/services.service.js";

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
    [Queue, QueueEntry, Service, UserCredentials].map((m) => m.init()),
  );
});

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

let admin;

beforeEach(async () => {
  admin = await UserCredentials.create({
    email: "admin@uh.edu",
    passwordHash: "test-hash",
    role: "administrator",
  });
});

async function makeService(name, { status = "open", ...overrides } = {}) {
  const service = await Service.create({
    name,
    description: `${name} help.`,
    expectedDuration: 10,
    priority: "high",
    ...overrides,
  });
  const queue = await Queue.create({ serviceId: service._id, status });
  return { service, queue };
}

let ticketCount = 0;

function makeEntry({ service, queue }, overrides = {}) {
  ticketCount += 1;
  return QueueEntry.create({
    queueId: queue._id,
    serviceId: service._id,
    serviceName: service.name,
    userId: new mongoose.Types.ObjectId(),
    userEmail: `user${ticketCount}@uh.edu`,
    ticketNumber: `Q-${ticketCount}`,
    title: "Need help",
    description: "Something is not working.",
    priority: service.priority,
    status: "served",
    joinedAt: new Date("2026-11-01T09:00:00Z"),
    finishedAt: new Date("2026-11-01T09:20:00Z"),
    ...overrides,
  });
}

function filtersFor(query) {
  return parseReportFilters(query).filters;
}

function rowNamed(report, name) {
  return report.rows.find((row) => row.name === name);
}

function summaryOf(report) {
  return Object.fromEntries(report.summary.map((i) => [i.label, i.value]));
}

// ---------- tests ----------

describe("Service report", () => {
  test("describes a service and counts its queue activity", async () => {
    const reset = await makeService("Password Reset");
    await makeEntry(reset, { status: "served" });
    await makeEntry(reset, { status: "canceled" });
    await makeEntry(reset, {
      status: "waiting",
      joinedAt: new Date("2026-11-03T14:00:00Z"),
      finishedAt: null,
    });

    const report = await buildServicesReport();

    expect(report.rows).toEqual([
      {
        name: "Password Reset",
        description: "Password Reset help.",
        expectedDuration: 10,
        priority: "high",
        status: "Open",
        waitingNow: 1,
        totalJoins: 3,
        lastActivity: "2026-11-03T14:00:00.000Z",
      },
    ]);
  });

  test("has a column for every field in a row", async () => {
    await makeService("Password Reset");

    const report = await buildServicesReport();

    expect(report.columns.map((c) => c.key)).toEqual(
      Object.keys(report.rows[0]),
    );
  });

  test("lists a service with no activity", async () => {
    await makeService("Hardware Repair", { status: "closed" });

    const [row] = (await buildServicesReport()).rows;

    expect(row).toMatchObject({
      status: "Closed",
      waitingNow: 0,
      totalJoins: 0,
      lastActivity: null,
    });
  });

  test("shows a service without a queue as closed", async () => {
    await Service.create({
      name: "No Queue Yet",
      description: "Not set up.",
      expectedDuration: 5,
      priority: "low",
    });

    const [row] = (await buildServicesReport()).rows;

    expect(row.status).toBe("Closed");
  });

  test("keeps a deleted service, named from its past entries", async () => {
    await makeService("Wi-Fi Help");
    const old = await makeService("Printer Help");
    await makeEntry(old);
    const deleted = await deleteService(admin.email, String(old.service._id));
    expect(deleted.success).toBe(true);

    const report = await buildServicesReport();

    expect(report.rows.map((r) => r.name)).toEqual([
      "Wi-Fi Help",
      "Printer Help",
    ]);
    expect(rowNamed(report, "Printer Help")).toEqual({
      name: "Printer Help",
      description: null,
      expectedDuration: null,
      priority: null,
      status: "Deleted",
      waitingNow: 0,
      totalJoins: 1,
      lastActivity: "2026-11-01T09:20:00.000Z",
    });
  });

  test("names a deleted service from its newest entry", async () => {
    const old = await makeService("Printer Help");
    await makeEntry(old, {
      serviceName: "Printing",
      joinedAt: new Date("2026-10-01T09:00:00Z"),
    });
    await makeEntry(old, { serviceName: "Printer Help" });
    await Service.deleteOne({ _id: old.service._id });

    const report = await buildServicesReport();

    expect(report.rows).toHaveLength(1);
    expect(report.rows[0]).toMatchObject({
      name: "Printer Help",
      totalJoins: 2,
    });
  });

  test("uses the current name of a renamed service", async () => {
    const reset = await makeService("Password Reset");
    await makeEntry(reset, { serviceName: "Old Name" });

    const report = await buildServicesReport();

    expect(report.rows.map((r) => r.name)).toEqual(["Password Reset"]);
  });

  test("date filters limit joins and last activity but not who is waiting", async () => {
    const reset = await makeService("Password Reset");
    await makeEntry(reset, {
      joinedAt: new Date("2026-10-10T09:00:00Z"),
      finishedAt: new Date("2026-10-10T09:30:00Z"),
    });
    await makeEntry(reset, {
      joinedAt: new Date("2026-11-05T23:50:00Z"),
      finishedAt: new Date("2026-11-06T00:10:00Z"),
    });
    await makeEntry(reset, {
      status: "waiting",
      joinedAt: new Date("2026-11-20T09:00:00Z"),
      finishedAt: null,
    });

    const report = await buildServicesReport(
      filtersFor({ from: "2026-11-01", to: "2026-11-05" }),
    );

    expect(report.rows[0]).toMatchObject({
      waitingNow: 1,
      totalJoins: 1,
      lastActivity: "2026-11-06T00:10:00.000Z",
    });
  });

  test("keeps services that have nothing inside the date range", async () => {
    const reset = await makeService("Password Reset");
    const old = await makeService("Printer Help");
    await makeEntry(reset);
    await makeEntry(old);
    await Service.deleteOne({ _id: old.service._id });

    const report = await buildServicesReport(
      filtersFor({ from: "2027-01-01" }),
    );

    expect(report.rows).toHaveLength(2);
    expect(report.rows.every((r) => r.totalJoins === 0)).toBe(true);
    expect(report.rows.every((r) => r.lastActivity === null)).toBe(true);
  });

  test("filters to one service", async () => {
    const reset = await makeService("Password Reset");
    const wifi = await makeService("Wi-Fi Help");
    await makeEntry(reset);
    await makeEntry(wifi);

    const report = await buildServicesReport(
      filtersFor({ serviceId: String(wifi.service._id) }),
    );

    expect(report.rows.map((r) => r.name)).toEqual(["Wi-Fi Help"]);
    expect(report.rows[0].totalJoins).toBe(1);
  });

  test("filters to a deleted service", async () => {
    await makeService("Password Reset");
    const old = await makeService("Printer Help");
    await makeEntry(old);
    await Service.deleteOne({ _id: old.service._id });

    const report = await buildServicesReport(
      filtersFor({ serviceId: String(old.service._id) }),
    );

    expect(report.rows.map((r) => r.name)).toEqual(["Printer Help"]);
  });

  test("an unknown service id gives no rows", async () => {
    await makeService("Password Reset");

    const report = await buildServicesReport(
      filtersFor({ serviceId: String(new mongoose.Types.ObjectId()) }),
    );

    expect(report.rows).toEqual([]);
  });

  test("totals the rows in the summary", async () => {
    const reset = await makeService("Password Reset");
    const old = await makeService("Printer Help");
    await makeEntry(reset, { status: "waiting", finishedAt: null });
    await makeEntry(old);
    await Service.deleteOne({ _id: old.service._id });

    expect(summaryOf(await buildServicesReport())).toEqual({
      "Current services": 1,
      "Deleted services": 1,
      "Waiting now": 1,
      "Total joins": 2,
    });
  });

  test("exports to CSV with a header and one line per service", async () => {
    await makeService("Password Reset");

    const report = await buildServicesReport();
    const [header, line] = toCsv(report.columns, report.rows).split("\r\n");

    expect(header).toBe(
      "Service,Description,Expected duration (min),Priority,Status,Waiting now,Total joins,Last activity",
    );
    expect(line).toBe("Password Reset,Password Reset help.,10,high,Open,0,0,");
  });
});
