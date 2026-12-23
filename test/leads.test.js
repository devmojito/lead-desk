import { test } from "node:test";
import assert from "node:assert/strict";
import { startTestServer, addUser } from "./helpers.js";
import { openDb, migrate } from "../server/db.js";
import { runDigest } from "../server/lib/digest.js";
import { createApp } from "../server/app.js";

test("health check responds", async () => {
  const t = await startTestServer();
  const res = await t.request("/api/health");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });
  await t.close();
});

test("enquiry form rejects a missing email", async () => {
  const t = await startTestServer();
  const res = await t.request("/api/leads", {
    method: "POST",
    body: { name: "A", message: "Hi" },
  });
  assert.equal(res.status, 400);
  await t.close();
});

test("admin can list leads", async () => {
  const t = await startTestServer();

  try {
    addUser(t.db, {
      id: 1,
      role: "admin",
      team: "sales",
    });

    const createResponse = await t.request("/api/leads", {
      method: "POST",
      body: {
        name: "A",
        email: "a@mail.example",
        message: "Hi",
        submission_id: "admin-test-001",
      },
    });

    assert.equal(createResponse.status, 201);

    const res = await t.request("/api/leads", {
      userId: 1,
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.length, 1);
  } finally {
    await t.close();
  }
});

test("incident 1: digest includes leads received at the end of the previous IST day", async () => {
  const db = openDb(":memory:");
  migrate(db);

  // 23:59:59.999 IST on December 22.
  db.prepare(
    `INSERT INTO leads (name, email, message, team, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(
    "Late Night Lead",
    "late@test.example",
    "Test message",
    "sales",
    "2026-12-22T18:29:59.999Z",
  );

  // Exactly 00:00 IST on December 23.
  db.prepare(
    `INSERT INTO leads (name, email, message, team, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(
    "Next Day Lead",
    "next@test.example",
    "Test message",
    "sales",
    "2026-12-22T18:30:00.000Z",
  );

  let sentMessage;

  const mailer = {
    async send(message) {
      sentMessage = message;
    },
  };

  // 09:00 AM IST on December 23.
  const result = await runDigest(
    db,
    mailer,
    new Date("2026-12-23T03:30:00.000Z"),
  );

  assert.equal(result.date, "2026-12-22");
  assert.equal(result.count, 1);
  assert.equal(result.leads[0].name, "Late Night Lead");

  assert.match(sentMessage.body, /Late Night Lead/);
  assert.doesNotMatch(sentMessage.body, /Next Day Lead/);

  db.close();
});

test("incident 2: leads today count remains consistent across Express instances", async () => {
  const db = openDb(":memory:");
  migrate(db);
  const clock = () => new Date("2026-12-23T03:30:00.000Z");
  const mailer = {
    async send() {},
  };
  // Create the first Express application.
  const app1 = createApp({ db, mailer, clock });
  const server1 = await new Promise((resolve) => {
    const server = app1.listen(0, () => resolve(server));
  });
  let server2;
  try {
    const timestamps = [
      "2026-12-22T18:30:00.000Z",
      "2026-12-23T01:00:00.000Z",
      "2026-12-23T02:00:00.000Z",
    ];
    // Create three leads through the first application.
    for (let i = 0; i < timestamps.length; i += 1) {
      const response = await fetch(
        `http://127.0.0.1:${server1.address().port}/api/leads`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: `Test Lead ${i + 1}`,
            email: `lead${i + 1}@test.example`,
            message: "Test message",
            submission_id: `incident-2-test-${i + 1}`,
          }),
        },
      );
      assert.equal(response.status, 201);
      const lead = await response.json();
      // Set deterministic timestamps within the current IST day.
      db.prepare("UPDATE leads SET created_at = ? WHERE id = ?").run(
        timestamps[i],
        lead.id,
      );
    }
    // Create a new Express application using the same database.
    const app2 = createApp({ db, mailer, clock });
    server2 = await new Promise((resolve) => {
      const server = app2.listen(0, () => resolve(server));
    });
    // Check the count from the first application.
    const response1 = await fetch(
      `http://127.0.0.1:${server1.address().port}/api/stats`,
    );
    const stats1 = await response1.json();
    // Check the count from the newly created application.
    const response2 = await fetch(
      `http://127.0.0.1:${server2.address().port}/api/stats`,
    );
    const stats2 = await response2.json();
    assert.equal(response1.status, 200);
    assert.equal(response2.status, 200);

    assert.equal(stats1.leadsToday, 3);
    assert.equal(stats2.leadsToday, 3);
    assert.equal(stats1.leadsToday, stats2.leadsToday);
  } finally {
    await Promise.all([
      new Promise((resolve) => server1.close(resolve)),
      ...(server2 ? [new Promise((resolve) => server2.close(resolve))] : []),
    ]);
    db.close();
  }
});

test("incident 3: leads list loads all details without N+1 queries", async () => {
  const rawDb = openDb(":memory:");
  migrate(rawDb);
  addUser(rawDb, {
    id: 1,
    role: "admin",
    team: "sales",
  });
  const executedQueries = [];
  // Track database query executions.
  const db = {
    prepare(sql) {
      const statement = rawDb.prepare(sql);
      return {
        get(...params) {
          executedQueries.push(sql);
          return statement.get(...params);
        },
        all(...params) {
          executedQueries.push(sql);
          return statement.all(...params);
        },
        run(...params) {
          executedQueries.push(sql);
          return statement.run(...params);
        },
      };
    },
  };
  const app = createApp({
    db,
    mailer: { async send() {} },
  });
  const server = await new Promise((resolve) => {
    const instance = app.listen(0, () => resolve(instance));
  });
  try {
    // Create four leads with different note counts.
    const leadIds = [];
    for (let i = 1; i <= 4; i += 1) {
      const result = rawDb
        .prepare(
          `
        INSERT INTO leads (
          name, email, message, team, owner_id
        )
        VALUES (?, ?, ?, ?, ?)
      `,
        )
        .run(`Lead ${i}`, `lead${i}@test.example`, "Test message", "sales", 1);
      leadIds.push(Number(result.lastInsertRowid));
    }
    // Add notes: 2, 0, 1 and 3 respectively.
    const insertNote = rawDb.prepare(`
      INSERT INTO notes (lead_id, author_id, body, content)
      VALUES (?, ?, ?, ?)
    `);
    const noteCounts = [2, 0, 1, 3];
    for (let i = 0; i < leadIds.length; i += 1) {
      for (let j = 0; j < noteCounts[i]; j += 1) {
        insertNote.run(leadIds[i], 1, `Note ${j + 1}`, `Note ${j + 1}`);
      }
    }
    executedQueries.length = 0;
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api/leads`,
      {
        headers: {
          "x-user-id": "1",
        },
      },
    );
    assert.equal(response.status, 200);
    const leads = await response.json();
    assert.equal(leads.length, 4);
    const byName = Object.fromEntries(leads.map((lead) => [lead.name, lead]));
    assert.equal(byName["Lead 1"].owner_name, "User 1");
    assert.equal(byName["Lead 1"].notes_count, 2);
    assert.equal(byName["Lead 2"].notes_count, 0);
    assert.equal(byName["Lead 3"].notes_count, 1);
    assert.equal(byName["Lead 4"].notes_count, 3);
    // One query loads the current user.
    // One query loads all leads and their details.
    assert.equal(
      executedQueries.length,
      2,
      `Expected 2 database queries, got ${executedQueries.length}`,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    rawDb.close();
  }
});

test("incident 4: managers can only access leads belonging to their team", async () => {
  const t = await startTestServer();
  try {
    // Create users.
    addUser(t.db, {
      id: 1,
      role: "admin",
      team: "sales",
    });
    addUser(t.db, {
      id: 2,
      role: "manager",
      team: "sales",
    });
    addUser(t.db, {
      id: 3,
      role: "manager",
      team: "accounts",
    });
    // Create a Sales lead.
    const salesLead = t.db
      .prepare(
        `
      INSERT INTO leads (name, email, message, team)
      VALUES (?, ?, ?, ?)
    `,
      )
      .run("Sales Lead", "sales@test.example", "Sales enquiry", "sales");
    // Create an Accounts lead.
    const accountsLead = t.db
      .prepare(
        `
      INSERT INTO leads (name, email, message, team)
      VALUES (?, ?, ?, ?)
    `,
      )
      .run(
        "Accounts Lead",
        "accounts@test.example",
        "Accounts enquiry",
        "accounts",
      );
    const salesLeadId = Number(salesLead.lastInsertRowid);
    const accountsLeadId = Number(accountsLead.lastInsertRowid);
    // Sales manager should only see Sales leads.
    const salesResponse = await t.request("/api/leads", {
      userId: 2,
    });
    assert.equal(salesResponse.status, 200);
    assert.equal(salesResponse.body.length, 1);
    assert.equal(salesResponse.body[0].name, "Sales Lead");
    assert.equal(salesResponse.body[0].team, "sales");
    // Accounts manager should only see Accounts leads.
    const accountsResponse = await t.request("/api/leads", {
      userId: 3,
    });
    assert.equal(accountsResponse.status, 200);
    assert.equal(accountsResponse.body.length, 1);
    assert.equal(accountsResponse.body[0].name, "Accounts Lead");
    // Sales manager cannot directly access an Accounts lead.
    const detailResponse = await t.request(`/api/leads/${accountsLeadId}`, {
      userId: 2,
    });
    assert.equal(detailResponse.status, 404);
    // Sales manager cannot add notes to an Accounts lead.
    const noteResponse = await t.request(`/api/leads/${accountsLeadId}/notes`, {
      method: "POST",
      userId: 2,
      body: {
        text: "Unauthorized note",
      },
    });
    assert.equal(noteResponse.status, 404);
    // Confirm that no unauthorized note was inserted.
    const noteCount = t.db
      .prepare("SELECT COUNT(*) AS count FROM notes WHERE lead_id = ?")
      .get(accountsLeadId);
    assert.equal(noteCount.count, 0);
    // Admin should still see both teams.
    const adminResponse = await t.request("/api/leads", {
      userId: 1,
    });
    assert.equal(adminResponse.status, 200);
    assert.equal(adminResponse.body.length, 2);
    // Sales manager can still access their own team's lead.
    const ownLeadResponse = await t.request(`/api/leads/${salesLeadId}`, {
      userId: 2,
    });
    assert.equal(ownLeadResponse.status, 200);
    assert.equal(ownLeadResponse.body.name, "Sales Lead");
  } finally {
    await t.close();
  }
});


test('incident 5: migration restores existing note content', () => {
  const db = openDb(':memory:');

  try {
    // Simulate an existing production database.
    db.exec(`
      CREATE TABLE schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL
      );

      INSERT INTO schema_migrations (name, applied_at)
      VALUES
        ('001_init.sql', '2026-12-20T00:00:00.000Z'),
        ('002_notes.sql', '2026-12-20T00:00:00.000Z'),
        ('003_notes_content.sql', '2026-12-20T00:00:00.000Z'),
        ('004_lead_list_indexes.sql', '2026-12-20T00:00:00.000Z');

      -- Required by migration 006.
      CREATE TABLE leads (
        id INTEGER PRIMARY KEY,
        submission_id TEXT
      );

      -- Existing notes table after migration 003.
      CREATE TABLE notes (
        id INTEGER PRIMARY KEY,
        lead_id INTEGER NOT NULL,
        author_id INTEGER NOT NULL,
        body TEXT NOT NULL,
        created_at TEXT NOT NULL,
        content TEXT
      );
    `);

    const insertNote = db.prepare(`
      INSERT INTO notes (
        id, lead_id, author_id, body, created_at, content
      )
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    // Existing note with NULL content.
    insertNote.run(
      1,
      10,
      1,
      'First existing customer note',
      '2026-12-20T10:00:00.000Z',
      null,
    );

    // Existing note with empty content.
    insertNote.run(
      2,
      11,
      1,
      'Second existing customer note',
      '2026-12-20T11:00:00.000Z',
      '',
    );

    // Existing populated content must not be overwritten.
    insertNote.run(
      3,
      12,
      1,
      'Original note body',
      '2026-12-20T12:00:00.000Z',
      'Existing formatted note',
    );

    // Apply migrations 005 and 006.
    const applied = migrate(db);

    assert.deepEqual(applied, [
      '005_backfill_note_content.sql',
      '006_unique_lead_submission_id.sql',
    ]);

    const notes = db.prepare(`
      SELECT id, body, content
      FROM notes
      ORDER BY id
    `).all();

    assert.equal(notes.length, 3);

    assert.equal(
      notes[0].content,
      'First existing customer note',
    );

    assert.equal(
      notes[1].content,
      'Second existing customer note',
    );

    assert.equal(
      notes[2].content,
      'Existing formatted note',
    );

    // Original body values must remain unchanged.
    assert.equal(
      notes[0].body,
      'First existing customer note',
    );

    assert.equal(
      notes[1].body,
      'Second existing customer note',
    );

    // Verify migration 006 also created the unique index.
    const indexes = db.prepare(`
      PRAGMA index_list('leads')
    `).all();

    assert.ok(
      indexes.some(
        (index) => index.name === 'idx_leads_submission_id_unique',
      ),
    );

    // Migrations should not execute again.
    assert.deepEqual(migrate(db), []);

  } finally {
    db.close();
  }
});


test("enquiry form creates a lead and sends a thank-you email", async () => {
  const t = await startTestServer();

  try {
    const res = await t.request("/api/leads", {
      method: "POST",
      body: {
        name: "Test Person",
        email: "test@mail.example",
        message: "Hello",
        submission_id: "enquiry-test-001",
      },
    });

    assert.equal(res.status, 201);
    assert.equal(t.db.prepare("SELECT COUNT(*) AS n FROM leads").get().n, 1);
    assert.equal(t.db.prepare("SELECT COUNT(*) AS n FROM outbox").get().n, 1);
  } finally {
    await t.close();
  }
});

test("incident 6: duplicate submissions create only one lead and thank-you email", async () => {
  const t = await startTestServer();

  try {
    const submission = {
      name: "Prince",
      email: "prince@mail.example",
      message: "I am interested in your services.",
      team: "sales",
      submission_id: "duplicate-test-001",
    };

    // Simulate two requests arriving almost simultaneously
    // because a customer taps Send twice on a slow connection.
    const [first, second] = await Promise.all([
      t.request("/api/leads", {
        method: "POST",
        body: submission,
      }),
      t.request("/api/leads", {
        method: "POST",
        body: submission,
      }),
    ]);

    // One request creates the lead.
    assert.equal(first.status, 201);
    assert.equal(first.body.duplicate, false);

    // The other request receives the existing lead.
    assert.equal(second.status, 200);
    assert.equal(second.body.duplicate, true);

    // Both responses refer to the same lead.
    assert.equal(first.body.id, second.body.id);

    // Only one lead should exist.
    const leadCount = t.db.prepare("SELECT COUNT(*) AS n FROM leads").get().n;

    assert.equal(leadCount, 1);

    // Only one thank-you email should be created.
    const emailCount = t.db.prepare("SELECT COUNT(*) AS n FROM outbox").get().n;

    assert.equal(emailCount, 1);
  } finally {
    await t.close();
  }
});
