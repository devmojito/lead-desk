const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Returns the [start, end] instants for a calendar day in India (IST),
// independent of the timezone the server process happens to run in.
// `offsetDays` is relative to today: 0 for today, -1 for yesterday.
export function istDayWindow(now = new Date(), offsetDays = 0) {
  const ymd = new Date(now.getTime() + IST_OFFSET_MS + offsetDays * DAY_MS)
    .toISOString()
    .slice(0, 10);
  const start = new Date(`${ymd}T00:00:00.000+05:30`);
  const end = new Date(`${ymd}T23:59:59.999+05:30`);
  return { ymd, start, end };
}
