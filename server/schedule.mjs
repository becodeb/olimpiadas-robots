// The class timetable: Buenos Aires wall-clock helpers and validation. Pure functions, no server state.
export const TZ = 'America/Argentina/Buenos_Aires';
/** Phases that start at a clock time. "llegada" is where every class begins. */
export const TIMED = ['entrenar', 'desafios', 'aviso', 'torneo', 'premios'];
export const DEFAULT_TIMES = { entrenar: '12:50', desafios: '13:10', aviso: '13:22', torneo: '13:27', premios: '13:38' };
/** The Copa must finish at least this long before the awards. */
export const CUP_MARGIN_MS = 30000;
/** Smallest values the cup may be squeezed to when it starts late (ms). */
export const CUP_MINS = { reveal: 2000, gap: 3000, lead: 1500, bet: 10000 };

const FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

/** Buenos Aires date and time of an instant: { date: 'YYYY-MM-DD', hm: 'HH:MM', secOfDay, startOfDay (ms) }. */
export function localParts(ms) {
  const p = {};
  for (const x of FMT.formatToParts(new Date(ms))) p[x.type] = x.value;
  const secOfDay = (+p.hour % 24) * 3600 + +p.minute * 60 + +p.second;
  const whole = ms - (((ms % 1000) + 1000) % 1000);
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour === '24' ? '00' : p.hour}:${p.minute}`, secOfDay, startOfDay: whole - secOfDay * 1000 };
}

/** "13:05" -> minutes since midnight, or null when it is not a valid HH:MM. */
export function parseHM(str) {
  const m = typeof str === 'string' ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(str) : null;
  return m ? +m[1] * 60 + +m[2] : null;
}

/** Epoch ms of today's `hm` (today = the Buenos Aires day of `nowMs`). */
export function atToday(nowMs, hm) {
  return localParts(nowMs).startOfDay + parseHM(hm) * 60000;
}

/** Merges `patch` over `base` and checks all five times: valid HH:MM and strictly increasing. */
export function validateTimes(patch, base = DEFAULT_TIMES) {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return { ok: false, error: 'Faltan los horarios.' };
  const times = { ...base };
  for (const k of Object.keys(patch)) {
    if (!TIMED.includes(k)) return { ok: false, error: 'Ese paso no existe.' };
    if (parseHM(patch[k]) === null) return { ok: false, error: 'La hora tiene que ser así: 13:05.' };
    times[k] = patch[k];
  }
  for (let i = 1; i < TIMED.length; i++) {
    if (parseHM(times[TIMED[i]]) <= parseHM(times[TIMED[i - 1]])) return { ok: false, error: 'Cada paso tiene que ser después del anterior.' };
  }
  return { ok: true, times };
}

/**
 * Chooses how the Copa is laid out on the clock. `real` are the non-bye matches in play order, each with `durMs`.
 * `cfg` has the comfortable values; `available` is the time left until the deadline (Infinity when there is none).
 * Tries 3 live matches (the semis and the final), then 2, then only the final, squeezing bet windows, gaps, reveals
 * and the lead-in toward CUP_MINS. Returns { live: k, params, fits, total }.
 */
export function layoutCup(real, cfg, available) {
  const mins = {};
  for (const k of Object.keys(CUP_MINS)) mins[k] = Math.min(cfg[k], CUP_MINS[k]);
  const total = (k, p) => {
    const live = real.slice(-k);
    const pre = new Set(real.slice(0, real.length - k).map((m) => m.round)).size;
    return pre * p.reveal + p.lead + live.reduce((s, m) => s + p.bet + m.durMs, 0) + (live.length - 1) * p.gap;
  };
  const at = (s) => Object.fromEntries(Object.keys(mins).map((k) => [k, Math.round(mins[k] + (cfg[k] - mins[k]) * s)]));
  const most = Math.min(3, real.length);
  for (let k = most; k >= 1; k--) {
    if (total(k, cfg) <= available) return { live: k, params: { ...cfg }, fits: true, total: total(k, cfg) };
    const lo = total(k, mins);
    if (lo <= available) {
      const s = (available - lo) / (total(k, cfg) - lo);
      const params = at(Math.max(0, Math.min(1, s)));
      return { live: k, params, fits: true, total: total(k, params) };
    }
  }
  return { live: 1, params: { ...mins }, fits: false, total: total(1, mins) };
}
