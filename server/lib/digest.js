const SALES_HEAD = 'sales-head@leaddesk.example';

// Asia/Kolkata is UTC+05:30 for the whole year and does not observe DST,
// so IST midnights can be converted with a fixed +05:30 offset.
const IST_TIME_ZONE = 'Asia/Kolkata';

function istCalendarDate(instant) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

function addCalendarDays(ymd, days) {
  const [year, month, day] = ymd.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function istMidnightUtc(ymd) {
  return new Date(`${ymd}T00:00:00.000+05:30`);
}

// The daily summary covers the previous Asia/Kolkata calendar day.
// Boundaries are UTC instants so comparisons do not depend on the process timezone.
export function digestWindow(now = new Date()) {
  const ymd = addCalendarDays(istCalendarDate(now), -1);
  const start = istMidnightUtc(ymd);
  const end = istMidnightUtc(addCalendarDays(ymd, 1));
  return { ymd, start, end };
}

export async function runDigest(db, mailer, now = new Date()) {
  const { ymd, start, end } = digestWindow(now);
  const leads = db
    .prepare('SELECT id, name, email, team, created_at FROM leads WHERE created_at >= ? AND created_at < ? ORDER BY created_at')
    .all(start.toISOString(), end.toISOString());

  const lines = leads.map((l) => `- ${l.name} (${l.email}), ${l.team}`);
  const body = leads.length ? `${leads.length} new leads on ${ymd}:\n${lines.join('\n')}` : `No new leads on ${ymd}.`;
  await mailer.send({ to: SALES_HEAD, subject: `Lead summary for ${ymd}`, body });

  return { date: ymd, count: leads.length, leads };
}
