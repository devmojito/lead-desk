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

export function currentIstDayWindow(now = new Date()) {
  const ymd = istCalendarDate(now);
  const start = istMidnightUtc(ymd);
  const end = istMidnightUtc(addCalendarDays(ymd, 1));
  return { ymd, start, end };
}
