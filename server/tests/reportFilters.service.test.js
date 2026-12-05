import { describe, expect, test } from "vitest";

import {
  entryQuery,
  parseReportFilters,
  waitMinutes,
} from "../src/modules/reports/reportFilters.service.js";

const SERVICE_ID = "0123456789abcdef01234567";

describe("parseReportFilters", () => {
  test("no filters means everything, as JSON", () => {
    expect(parseReportFilters()).toEqual({
      success: true,
      filters: { from: null, to: null, serviceId: null },
      format: "json",
    });
  });

  test("blank values are ignored", () => {
    const result = parseReportFilters({ from: "", to: "", serviceId: "", format: "" });
    expect(result.success).toBe(true);
    expect(result.filters).toEqual({ from: null, to: null, serviceId: null });
  });

  test("reads UTC days, with the end day included in full", () => {
    const { filters, format } = parseReportFilters({
      from: "2026-11-01",
      to: "2026-11-01",
      serviceId: SERVICE_ID,
      format: "csv",
    });

    expect(filters.from.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(filters.to.toISOString()).toBe("2026-11-01T23:59:59.999Z");
    expect(filters.serviceId).toBe(SERVICE_ID);
    expect(format).toBe("csv");
  });

  test.each(["11/01/2026", "2026-02-30", "2026-13-01", "yesterday"])(
    "rejects the date %s",
    (value) => {
      const result = parseReportFilters({ from: value, to: value });
      expect(result.status).toBe(400);
      expect(Object.keys(result.details).sort()).toEqual(["from", "to"]);
    },
  );

  test("rejects a date sent twice", () => {
    const result = parseReportFilters({ from: ["2026-11-01", "2026-11-02"] });
    expect(result.details.from).toBeDefined();
  });

  test("rejects an end date before the start date", () => {
    const result = parseReportFilters({ from: "2026-11-02", to: "2026-11-01" });
    expect(result.details.to).toBe("End date must be on or after the start date.");
  });

  test("rejects a bad service id and an unknown format", () => {
    const result = parseReportFilters({ serviceId: "5", format: "pdf" });
    expect(result.status).toBe(400);
    expect(result.details.serviceId).toBeDefined();
    expect(result.details.format).toBeDefined();
  });
});

describe("entryQuery", () => {
  test("is empty without filters", () => {
    expect(entryQuery()).toEqual({});
    expect(entryQuery({ from: null, to: null, serviceId: null })).toEqual({});
  });

  test("filters on the join date and the service", () => {
    const from = new Date("2026-11-01T00:00:00.000Z");
    const to = new Date("2026-11-30T23:59:59.999Z");

    expect(entryQuery({ from, to, serviceId: SERVICE_ID })).toEqual({
      joinedAt: { $gte: from, $lte: to },
      serviceId: SERVICE_ID,
    });
    expect(entryQuery({ from })).toEqual({ joinedAt: { $gte: from } });
    expect(entryQuery({ to })).toEqual({ joinedAt: { $lte: to } });
  });
});

describe("waitMinutes", () => {
  const joinedAt = "2026-11-01T10:00:00.000Z";

  test("is the time from joining to being served, to one decimal", () => {
    const entry = { status: "served", joinedAt, finishedAt: "2026-11-01T10:12:20.000Z" };
    expect(waitMinutes(entry)).toBe(12.3);
  });

  test("is null for waiting and canceled entries", () => {
    expect(waitMinutes({ status: "waiting", joinedAt, finishedAt: null })).toBeNull();
    expect(waitMinutes({ status: "canceled", joinedAt, finishedAt: joinedAt })).toBeNull();
    expect(waitMinutes({ status: "served", joinedAt, finishedAt: null })).toBeNull();
    expect(waitMinutes()).toBeNull();
  });
});
