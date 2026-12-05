import express from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { createApp } from "../src/app.js";
import reportRoutes from "../src/modules/reports/reports.routes.js";
import { buildServicesReport } from "../src/modules/reports/services.report.service.js";
import { buildUsageReport } from "../src/modules/reports/usage.report.service.js";
import { buildUsersReport } from "../src/modules/reports/users.report.service.js";

// The three reports are replaced here, so these tests cover only the shared
// routing and need no database. Each report has its own test file.
vi.mock("../src/modules/reports/users.report.service.js", () => ({
  buildUsersReport: vi.fn(),
}));
vi.mock("../src/modules/reports/usage.report.service.js", () => ({
  buildUsageReport: vi.fn(),
}));
vi.mock("../src/modules/reports/services.report.service.js", () => ({
  buildServicesReport: vi.fn(),
}));

const SAMPLE = {
  columns: [{ key: "email", label: "Email" }],
  rows: [{ email: "student@uh.edu" }],
};

const servers = [];

async function listen(app) {
  const server = await new Promise((resolve) => {
    const started = app.listen(0, () => resolve(started));
  });
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}`;
}

let baseUrl;

beforeAll(async () => {
  const app = express();
  // Stands in for requireAuth.
  app.use((req, res, next) => {
    req.user = { role: req.get("x-test-role") };
    next();
  });
  app.use("/api/reports", reportRoutes);
  baseUrl = await listen(app);
});

afterAll(() => {
  for (const server of servers) server.close();
});

beforeEach(() => {
  vi.clearAllMocks();
  for (const build of [buildUsersReport, buildUsageReport, buildServicesReport]) {
    build.mockResolvedValue(SAMPLE);
  }
});

function get(path, role = "administrator") {
  return fetch(`${baseUrl}/api/reports${path}`, {
    headers: { "x-test-role": role },
  });
}

describe("report routes", () => {
  test.each(["users", "usage", "services"])("rejects a regular user on %s", async (name) => {
    const response = await get(`/${name}`, "user");
    expect(response.status).toBe(403);
    expect(buildUsersReport).not.toHaveBeenCalled();
  });

  test.each([
    ["users", buildUsersReport],
    ["usage", buildUsageReport],
    ["services", buildServicesReport],
  ])("returns the %s report as JSON", async (name, build) => {
    const response = await get(`/${name}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...SAMPLE, summary: [] });
    expect(build).toHaveBeenCalledWith({ from: null, to: null, serviceId: null });
  });

  test("passes the checked filters to the report", async () => {
    await get("/users?from=2026-11-01");
    expect(buildUsersReport).toHaveBeenCalledWith({
      from: new Date("2026-11-01T00:00:00.000Z"),
      to: null,
      serviceId: null,
    });
  });

  test("returns a summary when the report has one", async () => {
    const summary = [{ label: "Total served", value: 4 }];
    buildUsageReport.mockResolvedValue({ ...SAMPLE, summary });

    const response = await get("/usage");
    expect((await response.json()).summary).toEqual(summary);
  });

  test("downloads CSV as a named file", async () => {
    const response = await get("/users?format=csv");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/csv");
    expect(response.headers.get("content-disposition")).toMatch(
      /attachment; filename="?queuesmart-users-report-\d{4}-\d{2}-\d{2}\.csv/,
    );
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(bytes.toString("utf8")).toBe("\uFEFFEmail\r\nstudent@uh.edu\r\n");
  });

  test("answers 400 for bad filters without building the report", async () => {
    const response = await get("/users?from=soon");
    expect(response.status).toBe(400);
    expect((await response.json()).details.from).toBeDefined();
    expect(buildUsersReport).not.toHaveBeenCalled();
  });
});

describe("the app", () => {
  test("requires a login for reports", async () => {
    const url = await listen(createApp());
    const response = await fetch(`${url}/api/reports/users`);
    expect(response.status).toBe(401);
  });
});
