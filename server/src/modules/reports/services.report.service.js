import Queue from "../../models/Queue.js";
import QueueEntry from "../../models/QueueEntry.js";
import Service from "../../models/Service.js";
import { entryQuery } from "./reportFilters.service.js";

const COLUMNS = [
  { key: "name", label: "Service" },
  { key: "description", label: "Description" },
  { key: "expectedDuration", label: "Expected duration (min)" },
  { key: "priority", label: "Priority" },
  { key: "status", label: "Status" },
  { key: "waitingNow", label: "Waiting now" },
  { key: "totalJoins", label: "Total joins" },
  { key: "lastActivity", label: "Last activity" },
];

const ENTRY_FIELDS = "serviceId serviceName status joinedAt finishedAt";

function groupByService(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const id = String(entry.serviceId);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(entry);
  }
  return groups;
}

function lastActivity(entries) {
  let latest = null;
  for (const entry of entries) {
    for (const time of [entry.joinedAt, entry.finishedAt]) {
      if (time && (!latest || time > latest)) latest = time;
    }
  }
  return latest ? latest.toISOString() : null;
}

function savedName(entries) {
  return entries.reduce((newest, entry) =>
    entry.joinedAt > newest.joinedAt ? entry : newest,
  ).serviceName;
}

function activityColumns(allEntries, filteredEntries) {
  return {
    waitingNow: allEntries.filter((entry) => entry.status === "waiting").length,
    totalJoins: filteredEntries.length,
    lastActivity: lastActivity(filteredEntries),
  };
}

function byName(a, b) {
  return a.name.localeCompare(b.name);
}

export async function buildServicesReport(filters = {}) {
  const { serviceId } = filters;

  const [services, queues, allEntries, filteredEntries] = await Promise.all([
    Service.find(serviceId ? { _id: serviceId } : {}).lean(),
    Queue.find(serviceId ? { serviceId } : {}).lean(),
    QueueEntry.find(entryQuery({ serviceId })).select(ENTRY_FIELDS).lean(),
    QueueEntry.find(entryQuery(filters)).select(ENTRY_FIELDS).lean(),
  ]);

  const queueStatus = new Map(
    queues.map((queue) => [String(queue.serviceId), queue.status]),
  );
  const all = groupByService(allEntries);
  const filtered = groupByService(filteredEntries);

  const current = services.map((service) => {
    const id = String(service._id);
    return {
      name: service.name,
      description: service.description,
      expectedDuration: service.expectedDuration,
      priority: service.priority,
      status: queueStatus.get(id) === "open" ? "Open" : "Closed",
      ...activityColumns(all.get(id) ?? [], filtered.get(id) ?? []),
    };
  });

  const currentIds = new Set(services.map((service) => String(service._id)));
  const deleted = [...all]
    .filter(([id]) => !currentIds.has(id))
    .map(([id, entries]) => ({
      name: savedName(entries),
      description: null,
      expectedDuration: null,
      priority: null,
      status: "Deleted",
      ...activityColumns(entries, filtered.get(id) ?? []),
    }));

  const rows = [...current.sort(byName), ...deleted.sort(byName)];
  const total = (key) => rows.reduce((sum, row) => sum + row[key], 0);

  return {
    columns: COLUMNS,
    rows,
    summary: [
      { label: "Current services", value: current.length },
      { label: "Deleted services", value: deleted.length },
      { label: "Waiting now", value: total("waitingNow") },
      { label: "Total joins", value: total("totalJoins") },
    ],
  };
}
