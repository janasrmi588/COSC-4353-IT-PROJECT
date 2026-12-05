// Adds a few weeks of finished (served or canceled) queue entries so the
// reports have something to show in the demo. Run with: npm run seed:history
//
// Running it again adds nothing: every history entry has a fixed ticket
// number ("H-1", "H-2", ... per queue), and an entry is only inserted if that
// ticket does not exist yet. Nobody is left "waiting", so live queues are
// not affected.
import bcrypt from "bcryptjs";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { connectDatabase, disconnectDatabase } from "../db/connect.js";
import Queue from "../models/Queue.js";
import QueueEntry from "../models/QueueEntry.js";
import Service from "../models/Service.js";
import UserCredentials from "../models/UserCredentials.js";
import UserProfile from "../models/UserProfile.js";
import { STARTER_SERVICES, seedDatabase } from "./seed.js";

export const HISTORY_DAYS = 21;
export const HISTORY_PASSWORD = "student123";

export const HISTORY_USERS = [
  { email: "jordan.lee@uh.edu", name: "Jordan Lee" },
  { email: "maria.garcia@uh.edu", name: "Maria Garcia" },
  { email: "sam.patel@uh.edu", name: "Sam Patel" },
  { email: "chris.nguyen@uh.edu", name: "Chris Nguyen" },
  { email: "taylor.brooks@uh.edu", name: "Taylor Brooks" },
  { email: "student@uh.edu", name: "Demo Student" },
];

const TICKETS = {
  "Password Reset": ["Locked out of my account", "Password expired"],
  "Wi-Fi / Network Help": ["Wi-Fi keeps dropping", "VPN will not connect"],
  "Software Install Request": ["Need MATLAB installed", "Office license error"],
  "Hardware Repair": ["Laptop will not turn on", "Printer jams every page"],
};

// A small fixed-seed random number generator (mulberry32), so every run
// builds exactly the same history.
function makeRandom(seed) {
  let state = seed;
  return function random() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(random, list) {
  return list[Math.floor(random() * list.length)];
}

function profileNameField() {
  return UserProfile.schema.path("fullName") ? "fullName" : "displayName";
}

async function ensureHistoryUsers() {
  const users = [];
  let added = 0;
  const nameField = profileNameField();

  for (const person of HISTORY_USERS) {
    let user = await UserCredentials.findOne({ email: person.email });
    if (!user) {
      user = await UserCredentials.create({
        email: person.email,
        passwordHash: await bcrypt.hash(HISTORY_PASSWORD, 10),
        role: "user",
      });
      added += 1;
    }
    await UserProfile.updateOne(
      { userId: user._id },
      { $setOnInsert: { [nameField]: person.name } },
      { upsert: true },
    );
    users.push(user);
  }

  return { users, added };
}

// The plan for every history entry, before it is saved. `now` only moves the
// dates; ticket numbers and everything else stay the same between runs.
export function planHistory(now = new Date()) {
  const random = makeRandom(4353);
  const plan = [];
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  for (let daysAgo = HISTORY_DAYS; daysAgo >= 1; daysAgo--) {
    const day = new Date(today - daysAgo * 86_400_000);

    for (const service of STARTER_SERVICES) {
      // High priority services are busier. This must not depend on the date,
      // or a later run would plan a different number of tickets.
      const busy = service.priority === "high" ? 4 : 2;
      const visits = Math.floor(random() * (busy + 1));

      for (let i = 0; i < visits; i++) {
        // Between 9:00 and 17:00 Houston time (15:00 to 23:00 UTC).
        const joinedAt = new Date(
          day.getTime() + (15 * 60 + Math.floor(random() * 480)) * 60_000,
        );
        const served = random() < 0.85;
        const waitMinutes = served
          ? Math.round(service.expectedDuration * (0.4 + random() * 1.6))
          : Math.round(3 + random() * 12);

        plan.push({
          serviceName: service.name,
          userIndex: Math.floor(random() * HISTORY_USERS.length),
          title: pick(random, TICKETS[service.name] ?? ["Help needed"]),
          status: served ? "served" : "canceled",
          joinedAt,
          finishedAt: new Date(joinedAt.getTime() + waitMinutes * 60_000),
        });
      }
    }
  }

  return plan;
}

// Expects Mongoose to be connected already. Returns how much it added.
export async function seedHistory(now = new Date()) {
  await seedDatabase();
  await QueueEntry.init();

  const { users, added: usersAdded } = await ensureHistoryUsers();
  const admin = await UserCredentials.findOne({ role: "administrator" }).lean();

  const services = new Map();
  for (const item of STARTER_SERVICES) {
    const service = await Service.findOne({
      nameKey: item.name.trim().toLowerCase(),
    }).lean();
    const queue = service && (await Queue.findOne({ serviceId: service._id }).lean());
    if (queue) services.set(item.name, { service, queue, count: 0 });
  }

  let entriesAdded = 0;
  for (const item of planHistory(now)) {
    const target = services.get(item.serviceName);
    if (!target) continue;

    target.count += 1;
    const user = users[item.userIndex];
    const ticketNumber = `H-${target.count}`;

    const result = await QueueEntry.updateOne(
      { queueId: target.queue._id, ticketNumber },
      {
        $setOnInsert: {
          queueId: target.queue._id,
          serviceId: target.service._id,
          serviceName: target.service.name,
          userId: user._id,
          userEmail: user.email,
          ticketNumber,
          title: item.title,
          description: `${item.title}. (Demo history entry.)`,
          status: item.status,
          priority: target.service.priority,
          sortOrder: item.joinedAt.getTime(),
          joinedAt: item.joinedAt,
          finishedAt: item.finishedAt,
          ...(item.status === "served" && admin ? { servedBy: admin._id } : {}),
        },
      },
      { upsert: true },
    );
    entriesAdded += result.upsertedCount;
  }

  return { users: usersAdded, entries: entriesAdded };
}

async function main() {
  try {
    await connectDatabase();
    const added = await seedHistory();
    console.log(
      `History seed finished. Added ${added.users} users and ${added.entries} past queue entries.`,
    );
  } catch (error) {
    console.error("History seed failed:", error.message);
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
}

const startedDirectly =
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href.toLowerCase() ===
    import.meta.url.toLowerCase();

if (startedDirectly) {
  await main();
}
