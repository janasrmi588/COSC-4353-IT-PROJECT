import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest";

import { createApp } from "../src/app.js";
import Notification from "../src/models/Notification.js";
import Queue from "../src/models/Queue.js";
import QueueEntry from "../src/models/QueueEntry.js";
import Service from "../src/models/Service.js";
import Session from "../src/models/Session.js";
import UserCredentials from "../src/models/UserCredentials.js";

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
    [Notification, Queue, QueueEntry, Service, Session, UserCredentials].map(
      (m) => m.init(),
    ),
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
  vi.restoreAllMocks();
  const collections = Object.values(mongoose.connection.collections);
  await Promise.all(collections.map((c) => c.deleteMany({})));
});

// ---------- fixtures and helpers ----------

const app = createApp();
const PASSWORD = "test-password-1";
const SERVICE = {
  name: "Password Reset",
  description: "Reset your account.",
  expectedDuration: 10,
  priority: "high",
};

let userToken;
let adminToken;

async function logIn(email) {
  const response = await request(app)
    .post("/api/auth/login")
    .send({ email, password: PASSWORD });
  expect(response.status).toBe(200);
  return response.body.token;
}

beforeEach(async () => {
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  await UserCredentials.create([
    { email: "student@uh.edu", passwordHash, role: "user" },
    { email: "admin@uh.edu", passwordHash, role: "administrator" },
  ]);
  userToken = await logIn("student@uh.edu");
  adminToken = await logIn("admin@uh.edu");
});

function call(method, path, token) {
  const pending = request(app)[method](path);
  return token ? pending.set("Authorization", `Bearer ${token}`) : pending;
}

async function addService(overrides = {}) {
  const response = await call("post", "/api/services", adminToken).send({
    ...SERVICE,
    ...overrides,
  });
  expect(response.status).toBe(201);
  return response.body.service;
}

function join(serviceId, token = userToken) {
  return call("post", "/api/queue/join", token).send({
    serviceId,
    title: "Cannot log in",
    description: "My password stopped working.",
  });
}

const SOME_ID = "0123456789abcdef01234567";

// ---------- tests ----------

describe("health and errors", () => {
  test("answers the health check without a login", async () => {
    const response = await call("get", "/api/health");

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: "ok" });
  });

  test("answers 400 for a body that is not valid JSON", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await call("post", "/api/auth/login")
      .set("Content-Type", "application/json")
      .send("{not json");

    expect(response.status).toBe(400);
  });

  test("hides the details of a server error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(Service, "find").mockImplementation(() => {
      throw new Error("secret database detail");
    });

    const response = await call("get", "/api/services", userToken);

    expect(response.status).toBe(500);
    expect(response.body.message).not.toContain("secret");
  });
});

describe("auth routes", () => {
  test("registers, logs in and reports who is logged in", async () => {
    const account = { email: "new@uh.edu", password: PASSWORD };

    const registered = await call("post", "/api/auth/register").send(account);
    expect(registered.status).toBe(201);
    expect(registered.body.user.role).toBe("user");

    const token = await logIn(account.email);
    const me = await call("get", "/api/auth/me", token);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("new@uh.edu");
  });

  test("passes on registration and login failures", async () => {
    const taken = await call("post", "/api/auth/register").send({
      email: "student@uh.edu",
      password: PASSWORD,
    });
    expect(taken.status).toBe(409);

    const wrong = await call("post", "/api/auth/login").send({
      email: "student@uh.edu",
      password: "not-the-password",
    });
    expect(wrong.status).toBe(401);
    expect(wrong.body.token).toBeUndefined();

    expect((await call("post", "/api/auth/register")).status).toBe(400);
    expect((await call("post", "/api/auth/login")).status).toBe(400);
  });

  test.each(["register", "login"])(
    "answers 500 when the database fails during %s",
    async (route) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      for (const method of ["create", "findOne"]) {
        vi.spyOn(UserCredentials, method).mockImplementation(() => {
          throw new Error("database down");
        });
      }

      const response = await call("post", `/api/auth/${route}`).send({
        email: "new@uh.edu",
        password: PASSWORD,
      });

      expect(response.status).toBe(500);
    },
  );

  test("logging out ends only that session", async () => {
    const out = await call("post", "/api/auth/logout", userToken);
    expect(out.status).toBe(200);

    expect((await call("get", "/api/auth/me", userToken)).status).toBe(401);
    expect((await call("get", "/api/auth/me", adminToken)).status).toBe(200);
  });

  test("answers 500 when the session cannot be removed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(Session, "deleteOne").mockRejectedValue(
      new Error("database down"),
    );

    const response = await call("post", "/api/auth/logout", userToken);

    expect(response.status).toBe(500);
  });
});

describe("login is required", () => {
  test.each([
    ["get", "/api/auth/me"],
    ["post", "/api/auth/logout"],
    ["get", "/api/notifications"],
    ["patch", `/api/notifications/${SOME_ID}/read`],
    ["get", "/api/services"],
    ["post", "/api/services"],
    ["get", "/api/queue/mine"],
    ["post", "/api/queue/join"],
    ["get", "/api/history"],
    ["get", "/api/reports/services"],
  ])("%s %s without a token is 401", async (method, path) => {
    expect((await call(method, path)).status).toBe(401);
  });

  test("rejects a token that matches no session", async () => {
    const response = await call("get", "/api/services", "a".repeat(64));

    expect(response.status).toBe(401);
  });

  test("rejects an expired session", async () => {
    await Session.updateMany({}, { expiresAt: new Date(Date.now() - 1000) });

    expect((await call("get", "/api/services", userToken)).status).toBe(401);
  });

  test("rejects a session whose account is gone", async () => {
    await UserCredentials.deleteOne({ email: "student@uh.edu" });

    expect((await call("get", "/api/services", userToken)).status).toBe(401);
  });

  test("answers 500 when the session lookup fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(Session, "findOne").mockRejectedValue(new Error("database down"));

    expect((await call("get", "/api/services", userToken)).status).toBe(500);
  });
});

describe("a regular user cannot use admin actions", () => {
  test.each([
    ["post", "/api/services"],
    ["put", `/api/services/${SOME_ID}`],
    ["delete", `/api/services/${SOME_ID}`],
    ["get", "/api/queue"],
    ["post", "/api/queue/serve-next"],
    ["post", `/api/queue/${SOME_ID}/remove`],
    ["post", `/api/queue/${SOME_ID}/move`],
    ["get", "/api/reports/users"],
    ["get", "/api/reports/usage"],
    ["get", "/api/reports/services"],
  ])("%s %s is 403", async (method, path) => {
    const response = await call(method, path, userToken).send(SERVICE);

    expect(response.status).toBe(403);
    expect(await Service.countDocuments()).toBe(0);
  });
});

describe("service routes", () => {
  test("an admin creates, updates and deletes a service", async () => {
    const service = await addService();
    const path = `/api/services/${service.id}`;

    const updated = await call("put", path, adminToken).send({
      ...SERVICE,
      expectedDuration: 25,
    });
    expect(updated.status).toBe(200);
    expect(updated.body.service.expectedDuration).toBe(25);

    const listed = await call("get", "/api/services", userToken);
    expect(listed.body.services.map((s) => s.id)).toEqual([service.id]);

    expect((await call("delete", path, adminToken)).status).toBe(200);
    expect(await Service.countDocuments()).toBe(0);
  });

  test("passes on validation errors and bad ids", async () => {
    const invalid = await call("post", "/api/services", adminToken).send({});
    expect(invalid.status).toBe(400);
    expect(invalid.body.details.name).toBeDefined();

    for (const method of ["put", "delete"]) {
      const response = await call(method, "/api/services/nope", adminToken);
      expect(response.status).toBe(400);
    }
  });
});

describe("queue, history and notification routes", () => {
  test("a user joins, an admin serves, and the user sees the results", async () => {
    const service = await addService();

    const joined = await join(service.id);
    expect(joined.status).toBe(201);

    const mine = await call("get", "/api/queue/mine", userToken);
    expect(mine.body.entries).toHaveLength(1);

    const line = await call(
      "get",
      `/api/queue?serviceId=${service.id}`,
      adminToken,
    );
    expect(line.status).toBe(200);
    expect(line.body.queue).toHaveLength(1);

    const served = await call("post", "/api/queue/serve-next", adminToken).send(
      {
        serviceId: service.id,
      },
    );
    expect(served.status).toBe(200);

    const history = await call("get", "/api/history", userToken);
    expect(history.status).toBe(200);
    expect(history.body.history[0].outcome).toBe("Served");

    const notices = await call("get", "/api/notifications", userToken);
    expect(notices.status).toBe(200);
    expect(notices.body.unreadCount).toBeGreaterThan(0);

    const [first] = notices.body.notifications;
    const read = await call(
      "patch",
      `/api/notifications/${first.id}/read`,
      userToken,
    );
    expect(read.status).toBe(200);
    expect(read.body.notification.read).toBe(true);

    const unread = await call(
      "get",
      "/api/notifications?unread=true",
      userToken,
    );
    expect(unread.body.unreadCount).toBe(notices.body.unreadCount - 1);
  });

  test("a user leaves a queue", async () => {
    const service = await addService();
    const joined = await join(service.id);

    const left = await call(
      "post",
      `/api/queue/${joined.body.entry.id}/leave`,
      userToken,
    );

    expect(left.status).toBe(200);
    expect(left.body.entry.status).toBe("canceled");
  });

  test("an admin moves and removes users", async () => {
    const service = await addService();
    const passwordHash = await bcrypt.hash(PASSWORD, 4);
    await UserCredentials.create({
      email: "second@uh.edu",
      passwordHash,
      role: "user",
    });
    const first = await join(service.id);
    const second = await join(service.id, await logIn("second@uh.edu"));

    const moved = await call(
      "post",
      `/api/queue/${second.body.entry.id}/move`,
      adminToken,
    ).send({ direction: "up" });
    expect(moved.status).toBe(200);
    expect(moved.body.entry.position).toBe(1);
    expect(moved.body.message).toBe("Moved second@uh.edu to position 1.");

    const removed = await call(
      "post",
      `/api/queue/${first.body.entry.id}/remove`,
      adminToken,
    );
    expect(removed.status).toBe(200);
    expect(removed.body.entry.status).toBe("canceled");

    const line = await call(
      "get",
      `/api/queue?serviceId=${service.id}`,
      adminToken,
    );
    expect(line.body.queue.map((e) => e.userEmail)).toEqual(["second@uh.edu"]);

    const badMove = await call(
      "post",
      `/api/queue/${second.body.entry.id}/move`,
      adminToken,
    ).send({ direction: "sideways" });
    expect(badMove.status).toBe(400);
  });

  test("passes on queue errors", async () => {
    const invalid = await call("post", "/api/queue/join", userToken).send({});
    expect(invalid.status).toBe(400);
    expect(invalid.body.details.serviceId).toBeDefined();

    expect((await join(SOME_ID)).status).toBe(404);
    expect(
      (await call("post", "/api/queue/serve-next", adminToken)).status,
    ).toBe(404);
  });

  test("history and notifications reject bad requests", async () => {
    const badId = await call(
      "patch",
      "/api/notifications/nope/read",
      userToken,
    );
    expect(badId.status).toBe(400);

    const missing = await call(
      "patch",
      `/api/notifications/${SOME_ID}/read`,
      userToken,
    );
    expect(missing.status).toBe(404);

    const history = await call("get", "/api/history", userToken);
    expect(history.body.history).toEqual([]);
  });
});

describe("report routes", () => {
  test.each(["users", "usage", "services"])(
    "an admin can open the %s report",
    async (name) => {
      const response = await call("get", `/api/reports/${name}`, adminToken);

      expect(response.status).toBe(200);
      expect(Array.isArray(response.body.rows)).toBe(true);
    },
  );

  test("an admin downloads the service report as CSV", async () => {
    const service = await addService();
    await join(service.id);

    const response = await call(
      "get",
      "/api/reports/services?format=csv",
      adminToken,
    );

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/csv");
    expect(response.text).toContain(
      "Password Reset,Reset your account.,10,high,Open,1,1,",
    );
  });
});
