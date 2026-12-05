import { describe, expect, test } from "vitest";

import { toCsv } from "../src/modules/reports/csv.service.js";

const columns = [
  { key: "name", label: "Name" },
  { key: "count", label: "Count" },
];

describe("toCsv", () => {
  test("writes a header and one line per row, in column order", () => {
    const csv = toCsv(columns, [{ count: 2, name: "Password Reset", extra: "x" }]);
    expect(csv).toBe("Name,Count\r\nPassword Reset,2\r\n");
  });

  test("writes only the header when there are no rows", () => {
    expect(toCsv(columns, [])).toBe("Name,Count\r\n");
  });

  test("leaves missing values empty and keeps zero", () => {
    expect(toCsv(columns, [{ name: null, count: 0 }, {}])).toBe(
      "Name,Count\r\n,0\r\n,\r\n",
    );
  });

  test("quotes commas, quotes and line breaks", () => {
    const csv = toCsv(columns, [
      { name: 'Wi-Fi, "VPN"', count: 1 },
      { name: "two\nlines", count: 2 },
    ]);
    expect(csv).toBe('Name,Count\r\n"Wi-Fi, ""VPN""",1\r\n"two\nlines",2\r\n');
  });

  test.each(["=1+1", "+1", "-1", "@SUM(A1)"])(
    "stops the text %s from running as a formula",
    (name) => {
      expect(toCsv(columns, [{ name, count: 1 }])).toBe(`Name,Count\r\n'${name},1\r\n`);
    },
  );

  test("does not change negative numbers, and writes dates as ISO text", () => {
    const csv = toCsv(columns, [
      { name: new Date("2026-11-01T10:00:00.000Z"), count: -3 },
    ]);
    expect(csv).toBe("Name,Count\r\n2026-11-01T10:00:00.000Z,-3\r\n");
  });
});
