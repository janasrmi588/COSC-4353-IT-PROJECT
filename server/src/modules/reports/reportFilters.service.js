export const REPORT_FORMATS = ["json", "csv"];

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ID_PATTERN = /^[0-9a-fA-F]{24}$/;

function isBlank(value) {
  return value === undefined || value === null || value === "";
}

function parseDay(value, time) {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return null;

  const date = new Date(`${value}T${time}Z`);
  if (Number.isNaN(date.getTime())) return null;
  
  return date.toISOString().startsWith(value) ? date : null;
}

export function parseReportFilters(query = {}) {
  const errors = {};
  const filters = { from: null, to: null, serviceId: null };

  if (!isBlank(query.from)) {
    filters.from = parseDay(query.from, "00:00:00.000");
    if (!filters.from) {
      errors.from = "Start date must be a real date written as YYYY-MM-DD.";
    }
  }

  if (!isBlank(query.to)) {
    filters.to = parseDay(query.to, "23:59:59.999");
    if (!filters.to) {
      errors.to = "End date must be a real date written as YYYY-MM-DD.";
    }
  }

  if (filters.from && filters.to && filters.from > filters.to) {
    errors.to = "End date must be on or after the start date.";
  }

  if (!isBlank(query.serviceId)) {
    if (typeof query.serviceId === "string" && ID_PATTERN.test(query.serviceId)) {
      filters.serviceId = query.serviceId;
    } else {
      errors.serviceId = "Service id is not valid.";
    }
  }

  const format = isBlank(query.format) ? "json" : query.format;
  if (!REPORT_FORMATS.includes(format)) {
    errors.format = "Format must be json or csv.";
  }

  if (Object.keys(errors).length > 0) {
    return {
      success: false,
      status: 400,
      message: "Please check the report filters.",
      details: errors,
    };
  }

  return { success: true, filters, format };
}

export function entryQuery({ from, to, serviceId } = {}) {
  const query = {};

  if (from || to) {
    query.joinedAt = {};
    if (from) query.joinedAt.$gte = from;
    if (to) query.joinedAt.$lte = to;
  }
  if (serviceId) query.serviceId = serviceId;

  return query;
}

export function waitMinutes(entry) {
  if (entry?.status !== "served" || !entry.joinedAt || !entry.finishedAt) {
    return null;
  }

  const milliseconds = new Date(entry.finishedAt) - new Date(entry.joinedAt);
  return Math.round(milliseconds / 6000) / 10;
}
