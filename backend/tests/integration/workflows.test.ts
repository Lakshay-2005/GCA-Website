import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../../src/app";
import { prisma } from "../../src/db/prisma";
import { hashPassword } from "../../src/utils/password";

/**
 * End-to-end workflow coverage against the real (dev) Neon database via the
 * actual Express app + Prisma — not mocks — so authorization and state-machine
 * behavior is verified as it actually runs, not just its pure helpers
 * (docs/19 §27 test requirements).
 */
const app = createApp();
const runId = Date.now();
const PASSWORD = "TestPass123!";

async function register(role: "CAREGIVER" | "ELDER" | "TRUSTED_CONTACT", label: string) {
  const email = `${label}-${runId}@test.gca.invalid`;
  const res = await request(app).post("/api/v1/auth/register").send({ name: `${label} ${runId}`, email, password: PASSWORD, role });
  expect(res.status).toBe(201);
  return { token: res.body.data.accessToken as string, userId: res.body.data.user.id as string, email };
}

async function login(email: string, password: string) {
  const res = await request(app).post("/api/v1/auth/login").send({ email, password });
  return res;
}

describe("authentication", () => {
  it("rejects requests with no token", async () => {
    const res = await request(app).get("/api/v1/auth/me");
    expect(res.status).toBe(401);
  });

  it("registers, logs in, and returns the authenticated profile", async () => {
    const { token, email } = await register("CAREGIVER", "auth");
    const me = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe(email);
  });

  it("rejects an incorrect password", async () => {
    const { email } = await register("CAREGIVER", "badpw");
    const res = await login(email, "wrong-password");
    expect(res.status).toBe(401);
  });
});

describe("caregiver -> elder access and medication workflow", () => {
  let caregiver: { token: string; userId: string };
  let otherCaregiver: { token: string; userId: string };
  let elderId: string;
  let elderEmail: string;
  let medicationId: string;

  beforeAll(async () => {
    caregiver = await register("CAREGIVER", "cg-owner");
    otherCaregiver = await register("CAREGIVER", "cg-outsider");

    elderEmail = `elder-${runId}@test.gca.invalid`;
    const createElder = await request(app)
      .post("/api/v1/caregiver/elders")
      .set("Authorization", `Bearer ${caregiver.token}`)
      .send({ name: `Elder ${runId}`, email: elderEmail, password: PASSWORD });
    expect(createElder.status).toBe(201);
    elderId = createElder.body.data.id;
  });

  it("denies an unrelated caregiver access to the elder's medications", async () => {
    const res = await request(app)
      .get(`/api/v1/elders/${elderId}/medications`)
      .set("Authorization", `Bearer ${otherCaregiver.token}`);
    expect(res.status).toBe(403);
  });

  it("lets the owning caregiver create a medication with a recurring daily schedule", async () => {
    const res = await request(app)
      .post(`/api/v1/elders/${elderId}/medications`)
      .set("Authorization", `Bearer ${caregiver.token}`)
      .send({ name: "Metformin", dosage: "500mg", instructions: "With food", scheduleTimes: ["08:00", "20:00"] });
    expect(res.status).toBe(201);
    expect(res.body.data.scheduleTimes).toEqual(["08:00", "20:00"]);
    medicationId = res.body.data.id;
  });

  it("materializes today's doses on list and allows editing the medication", async () => {
    const list = await request(app)
      .get(`/api/v1/elders/${elderId}/medications`)
      .set("Authorization", `Bearer ${caregiver.token}`);
    expect(list.status).toBe(200);
    const medication = list.body.data.find((m: { id: string }) => m.id === medicationId);
    expect(medication.doses.length).toBeGreaterThan(0);

    const update = await request(app)
      .patch(`/api/v1/medications/${medicationId}`)
      .set("Authorization", `Bearer ${caregiver.token}`)
      .send({ dosage: "1000mg" });
    expect(update.status).toBe(200);
    expect(update.body.data.dosage).toBe("1000mg");
  });

  it("lets the elder confirm a dose and reports it in the adherence history", async () => {
    const elderLogin = await login(elderEmail, PASSWORD);
    expect(elderLogin.status).toBe(200);
    const elderToken = elderLogin.body.data.accessToken;

    // A dose that is actually due (scheduled 5 minutes ago) so the test does not depend on the clock.
    await prisma.medicationDose.create({ data: { medicationId, scheduledFor: new Date(Date.now() - 5 * 60_000), status: "DUE" } });

    const confirm = await request(app)
      .post(`/api/v1/medications/${medicationId}/confirm`)
      .set("Authorization", `Bearer ${elderToken}`)
      .send({});
    expect(confirm.status).toBe(200);
    expect(["TAKEN", "DELAYED"]).toContain(confirm.body.data.status);

    const history = await request(app)
      .get(`/api/v1/medications/${medicationId}/history`)
      .set("Authorization", `Bearer ${caregiver.token}`);
    expect(history.status).toBe(200);
    expect(history.body.data.adherence.totalDoses).toBeGreaterThan(0);
  });

  it("disables (soft-deletes) the medication instead of destroying dose history", async () => {
    const remove = await request(app)
      .delete(`/api/v1/medications/${medicationId}`)
      .set("Authorization", `Bearer ${caregiver.token}`);
    expect(remove.status).toBe(200);

    const activeOnly = await request(app)
      .get(`/api/v1/elders/${elderId}/medications`)
      .set("Authorization", `Bearer ${caregiver.token}`);
    expect(activeOnly.body.data.find((m: { id: string }) => m.id === medicationId)).toBeUndefined();

    const withInactive = await request(app)
      .get(`/api/v1/elders/${elderId}/medications?includeInactive=true`)
      .set("Authorization", `Bearer ${caregiver.token}`);
    const found = withInactive.body.data.find((m: { id: string }) => m.id === medicationId);
    expect(found.isActive).toBe(false);
  });

  describe("trusted contact consent restrictions", () => {
    let contact: { token: string; userId: string; email: string };

    beforeAll(async () => {
      contact = await register("TRUSTED_CONTACT", "contact");
      const add = await request(app)
        .post(`/api/v1/elders/${elderId}/trusted-contacts`)
        .set("Authorization", `Bearer ${caregiver.token}`)
        .send({ email: contact.email, relationshipLabel: "Sibling" });
      expect(add.status).toBe(201);
    });

    it("denies medication access before consent is granted", async () => {
      const res = await request(app)
        .get(`/api/v1/elders/${elderId}/medications`)
        .set("Authorization", `Bearer ${contact.token}`);
      expect(res.status).toBe(403);
    });

    it("allows medication access once the caregiver grants MEDICATION consent", async () => {
      const grant = await request(app)
        .patch(`/api/v1/elders/${elderId}/access`)
        .set("Authorization", `Bearer ${caregiver.token}`)
        .send({ granteeUserId: contact.userId, updates: [{ category: "MEDICATION", isGranted: true }] });
      expect(grant.status).toBe(200);

      const res = await request(app)
        .get(`/api/v1/elders/${elderId}/medications`)
        .set("Authorization", `Bearer ${contact.token}`);
      expect(res.status).toBe(200);
    });
  });

  describe("device registration and assignment", () => {
    let deviceId: string;

    it("registers, assigns, reports status, then unassigns a device", async () => {
      const register_ = await request(app)
        .post("/api/v1/devices")
        .set("Authorization", `Bearer ${caregiver.token}`)
        .send({ deviceIdentifier: `TEST-DEVICE-${runId}` });
      expect(register_.status).toBe(201);
      deviceId = register_.body.data.id;

      const assign = await request(app)
        .post(`/api/v1/devices/${deviceId}/assign`)
        .set("Authorization", `Bearer ${caregiver.token}`)
        .send({ elderId, telemetrySource: { type: "THINGSPEAK", channelId: `chan-${runId}` } });
      expect(assign.status).toBe(200);
      expect(assign.body.data.elderId).toBe(elderId);
      // A newly assigned device stays REGISTERED until real telemetry arrives.
      expect(assign.body.data.status).toBe("REGISTERED");
      expect(assign.body.data.freshness).toBe("NO_DATA");

      const status = await request(app)
        .get(`/api/v1/devices/${deviceId}/status`)
        .set("Authorization", `Bearer ${caregiver.token}`);
      expect(status.status).toBe(200);
      expect(status.body.data.telemetrySource.channelId).toBe(`chan-${runId}`);

      const unassign = await request(app)
        .post(`/api/v1/devices/${deviceId}/unassign`)
        .set("Authorization", `Bearer ${caregiver.token}`);
      expect(unassign.status).toBe(200);
      expect(unassign.body.data.elderId).toBeNull();
    });
  });

  describe("alert acknowledgement and resolution", () => {
    let alertId: string;

    it("lets the elder trigger SOS and creates a real EMERGENCY alert", async () => {
      const elderLogin = await login(elderEmail, PASSWORD);
      const elderToken = elderLogin.body.data.accessToken;

      const sos = await request(app).post("/api/v1/emergencies/sos").set("Authorization", `Bearer ${elderToken}`).send({});
      expect(sos.status).toBe(201);
      expect(sos.body.data.severity).toBe("EMERGENCY");
      alertId = sos.body.data.id;
    });

    it("lets the caregiver acknowledge then resolve the alert as real state transitions", async () => {
      const ack = await request(app)
        .post(`/api/v1/alerts/${alertId}/acknowledge`)
        .set("Authorization", `Bearer ${caregiver.token}`);
      expect(ack.status).toBe(200);
      expect(ack.body.data.status).toBe("ACKNOWLEDGED");
      expect(ack.body.data.acknowledgedByUserId).toBe(caregiver.userId);

      const resolve = await request(app)
        .post(`/api/v1/alerts/${alertId}/resolve`)
        .set("Authorization", `Bearer ${caregiver.token}`)
        .send({ resolutionNote: "False alarm, elder confirmed safe." });
      expect(resolve.status).toBe(200);
      expect(resolve.body.data.status).toBe("RESOLVED");

      const timeline = await request(app)
        .get(`/api/v1/alerts/${alertId}/timeline`)
        .set("Authorization", `Bearer ${caregiver.token}`);
      expect(timeline.status).toBe(200);
      expect(timeline.body.data.length).toBeGreaterThan(0);
    });

    it("denies an unrelated caregiver from acknowledging the alert", async () => {
      const res = await request(app)
        .post(`/api/v1/alerts/${alertId}/acknowledge`)
        .set("Authorization", `Bearer ${otherCaregiver.token}`);
      expect(res.status).toBe(403);
    });
  });
});

describe("admin user management", () => {
  let adminToken: string;
  let createdUserId: string;
  let createdEmail: string;

  beforeAll(async () => {
    // Admins cannot self-register; create one directly instead of depending on the demo seed.
    const email = `admin-${runId}@test.gca.invalid`;
    await prisma.user.create({ data: { name: "Test Admin", email, passwordHash: await hashPassword(PASSWORD), role: "ADMIN" } });
    const login_ = await login(email, PASSWORD);
    expect(login_.status).toBe(200);
    adminToken = login_.body.data.accessToken;
  });

  it("denies a non-admin from listing users", async () => {
    const { token } = await register("CAREGIVER", "not-admin");
    const res = await request(app).get("/api/v1/admin/users").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  it("creates, edits, disables, re-enables, then deletes a user", async () => {
    createdEmail = `admin-created-${runId}@test.gca.invalid`;
    const create = await request(app)
      .post("/api/v1/admin/users")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Admin Created", email: createdEmail, password: PASSWORD, role: "CAREGIVER" });
    expect(create.status).toBe(201);
    createdUserId = create.body.data.id;

    const edit = await request(app)
      .patch(`/api/v1/admin/users/${createdUserId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Admin Created Renamed" });
    expect(edit.status).toBe(200);
    expect(edit.body.data.name).toBe("Admin Created Renamed");

    const disable = await request(app)
      .patch(`/api/v1/admin/users/${createdUserId}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "DISABLED" });
    expect(disable.status).toBe(200);
    expect((await login(createdEmail, PASSWORD)).status).toBe(401);

    const enable = await request(app)
      .patch(`/api/v1/admin/users/${createdUserId}/status`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ status: "ACTIVE" });
    expect(enable.status).toBe(200);
    expect((await login(createdEmail, PASSWORD)).status).toBe(200);

    const del = await request(app).delete(`/api/v1/admin/users/${createdUserId}`).set("Authorization", `Bearer ${adminToken}`);
    expect(del.status).toBe(200);

    // Deleted accounts can no longer authenticate, and PII is anonymized rather than the row being destroyed.
    expect((await login(createdEmail, PASSWORD)).status).toBe(401);
    const raw = await prisma.user.findUnique({ where: { id: createdUserId } });
    expect(raw).not.toBeNull();
    expect(raw?.email).not.toBe(createdEmail);
    expect(raw?.deletedAt).not.toBeNull();
  });

  it("blocks deleting an already-deleted user again", async () => {
    const res = await request(app).delete(`/api/v1/admin/users/${createdUserId}`).set("Authorization", `Bearer ${adminToken}`);
    expect(res.status).toBe(404);
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});
