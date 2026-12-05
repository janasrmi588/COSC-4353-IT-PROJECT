import express from "express";

import { toCsv } from "./csv.service.js";
import { parseReportFilters } from "./reportFilters.service.js";
import { buildServicesReport } from "./services.report.service.js";
import { buildUsageReport } from "./usage.report.service.js";
import { buildUsersReport } from "./users.report.service.js";

const REPORTS = {
  users: buildUsersReport,
  usage: buildUsageReport,
  services: buildServicesReport,
};

// requireAuth (see app.js) has already set req.user from the login token.
function requireAdministrator(req, res, next) {
  if (req.user?.role !== "administrator") {
    return res
      .status(403)
      .json({ message: "Only administrators can view reports." });
  }
  return next();
}

function csvFileName(name) {
  const today = new Date().toISOString().slice(0, 10);
  return `queuesmart-${name}-report-${today}.csv`;
}

const router = express.Router();

router.use(requireAdministrator);

// Express 5 passes a rejected promise from an async handler to the error handler.
for (const [name, buildReport] of Object.entries(REPORTS)) {
  router.get(`/${name}`, async (req, res) => {
    const parsed = parseReportFilters(req.query);
    if (!parsed.success) {
      return res
        .status(parsed.status)
        .json({ message: parsed.message, details: parsed.details });
    }

    const report = await buildReport(parsed.filters);

    if (parsed.format === "csv") {
      res.attachment(csvFileName(name));
      // The leading byte-order mark makes Excel read the file as UTF-8.
      return res.send(`\uFEFF${toCsv(report.columns, report.rows)}`);
    }

    return res.json({
      columns: report.columns,
      rows: report.rows,
      summary: report.summary ?? [],
    });
  });
}

export default router;
