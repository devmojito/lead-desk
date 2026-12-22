
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const SALES_HEAD = 'sales-head@leaddesk.example';

// The daily summary covers "yesterday" in India (IST).
export function digestWindow(now = new Date()) {
  // Convert current time to IST.
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);

  // Calculate yesterday using the IST calendar date.
  const yesterday = new Date(
      Date.UTC(
          istNow.getUTCFullYear(),
          istNow.getUTCMonth(),
          istNow.getUTCDate() - 1
      )
  );

  const ymd = yesterday.toISOString().slice(0, 10);

  // Start and end boundaries are explicitly based on IST.
  // End is exclusive to avoid midnight boundary issues.
  const start = new Date(`${ymd}T00:00:00.000+05:30`);
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);

  return { ymd, start, end };
}

export async function runDigest(db, mailer, now = new Date()) {
  const { ymd, start, end } = digestWindow(now);

  // Fetch all leads created yesterday in IST.
  const leads = db
      .prepare(
          `SELECT id, name, email, team, created_at
       FROM leads
       WHERE created_at >= ? AND created_at < ?
       ORDER BY created_at`
      )
      .all(start.toISOString(), end.toISOString());

  const lines = leads.map(
      (lead) => `- ${lead.name} (${lead.email}), ${lead.team}`
  );

  const body = leads.length
      ? `${leads.length} new leads on ${ymd}:\n${lines.join('\n')}`
      : `No new leads on ${ymd}.`;

  await mailer.send({
    to: SALES_HEAD,
    subject: `Lead summary for ${ymd}`,
    body
  });

  return {
    date: ymd,
    count: leads.length,
    leads
  };
}
