// Queue usage statistics: one row per day, plus totals for the whole range.
import QueueEntry from "../../models/QueueEntry.js";
import { entryQuery } from "./reportFilters.service.js";

const COLUMNS = [
  { key: "date", label: "Date (UTC)" },
  { key: "joined", label: "Joined" },
  { key: "served", label: "Served" },
  { key: "canceled", label: "Canceled" },
  { key: "averageWait", label: "Average wait (min)" },
];

const ENTRY_FIELDS = "status joinedAt finishedAt";

// Minutes from joining to being served, or null if the entry was not served.
function waitMs(entry) {
  if (entry.status !== "served" || !entry.joinedAt || !entry.finishedAt) {
    return null;
  }
  return new Date(entry.finishedAt) - new Date(entry.joinedAt);
}

// Milliseconds to minutes, rounded to one decimal place.
function toMinutes(milliseconds) {
  return Math.round(milliseconds / 6000) / 10;
}

function average(values) {
  if (values.length === 0) return null;
  const total = values.reduce((sum, value) => sum + value, 0);
  return toMinutes(total / values.length);
}

// The UTC day an entry joined, as YYYY-MM-DD. The date filters use the same day.
function dayOf(entry) {
  return new Date(entry.joinedAt).toISOString().slice(0, 10);
}

// Groups entries by the day they joined. Exported so it can be tested
// without a database.
export function summarizeUsage(entries) {
  const days = new Map();
  const allWaits = [];
  let served = 0;
  let canceled = 0;

  for (const entry of entries) {
    const date = dayOf(entry);
    if (!days.has(date)) {
      days.set(date, { date, joined: 0, served: 0, canceled: 0, waits: [] });
    }
    const day = days.get(date);

    day.joined += 1;
    if (entry.status === "served") {
      day.served += 1;
      served += 1;
    } else if (entry.status === "canceled") {
      day.canceled += 1;
      canceled += 1;
    }

    const wait = waitMs(entry);
    if (wait !== null) {
      day.waits.push(wait);
      allWaits.push(wait);
    }
  }

  const rows = [...days.values()]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((day) => ({
      date: day.date,
      joined: day.joined,
      served: day.served,
      canceled: day.canceled,
      averageWait: average(day.waits),
    }));

  return {
    rows,
    summary: [
      { label: "Total served", value: served },
      { label: "Total canceled", value: canceled },
      { label: "Average wait (min)", value: average(allWaits) },
      {
        label: "Longest wait (min)",
        value: allWaits.length ? toMinutes(Math.max(...allWaits)) : null,
      },
    ],
  };
}

export async function buildUsageReport(filters = {}) {
  const entries = await QueueEntry.find(entryQuery(filters))
    .select(ENTRY_FIELDS)
    .lean();

  return { columns: COLUMNS, ...summarizeUsage(entries) };
}
