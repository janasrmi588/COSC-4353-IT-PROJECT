// Users and their queue participation history: one row per queue visit.
import QueueEntry from "../../models/QueueEntry.js";
import UserCredentials from "../../models/UserCredentials.js";
import UserProfile from "../../models/UserProfile.js";
import { entryQuery, waitMinutes } from "./reportFilters.service.js";

const COLUMNS = [
  { key: "name", label: "Name" },
  { key: "email", label: "Email" },
  { key: "service", label: "Service" },
  { key: "ticket", label: "Ticket" },
  { key: "title", label: "Issue" },
  { key: "status", label: "Status" },
  { key: "joinedAt", label: "Joined" },
  { key: "finishedAt", label: "Finished" },
  { key: "waitMinutes", label: "Wait (min)" },
];

function toIso(date) {
  return date ? new Date(date).toISOString() : null;
}

function visitRow(person, entry) {
  return {
    ...person,
    service: entry.serviceName,
    ticket: entry.ticketNumber,
    title: entry.title,
    status: entry.status,
    joinedAt: toIso(entry.joinedAt),
    finishedAt: toIso(entry.finishedAt),
    waitMinutes: waitMinutes(entry),
  };
}

function emptyRow(person) {
  return {
    ...person,
    service: null,
    ticket: null,
    title: null,
    status: "No history",
    joinedAt: null,
    finishedAt: null,
    waitMinutes: null,
  };
}

export async function buildUsersReport(filters = {}) {
  const [users, profiles, entries] = await Promise.all([
    UserCredentials.find({ role: "user" }).select("email").sort({ email: 1 }).lean(),
    UserProfile.find().select("userId displayName").lean(),
    QueueEntry.find(entryQuery(filters)).sort({ joinedAt: -1 }).lean(),
  ]);

  const names = new Map(
    profiles.map((profile) => [String(profile.userId), profile.displayName]),
  );
  const visits = new Map();
  for (const entry of entries) {
    const id = String(entry.userId);
    if (!visits.has(id)) visits.set(id, []);
    visits.get(id).push(entry);
  }

  // Users with no visits are listed only when nothing is filtered out.
  const unfiltered = !filters.from && !filters.to && !filters.serviceId;
  const rows = [];
  let listed = 0;

  for (const user of users) {
    const id = String(user._id);
    const person = { name: names.get(id) || null, email: user.email };
    const own = visits.get(id) ?? [];
    visits.delete(id);

    if (own.length > 0) {
      rows.push(...own.map((entry) => visitRow(person, entry)));
    } else if (unfiltered) {
      rows.push(emptyRow(person));
    } else {
      continue;
    }
    listed += 1;
  }

  // Visits from accounts that no longer exist still belong in the history.
  for (const [id, own] of visits) {
    const person = { name: names.get(id) || null, email: own[0].userEmail };
    rows.push(...own.map((entry) => visitRow(person, entry)));
    listed += 1;
  }

  const count = (status) => entries.filter((e) => e.status === status).length;

  return {
    columns: COLUMNS,
    rows,
    summary: [
      { label: "Users listed", value: listed },
      { label: "Queue visits", value: entries.length },
      { label: "Served", value: count("served") },
      { label: "Canceled", value: count("canceled") },
      { label: "Waiting", value: count("waiting") },
    ],
  };
}
