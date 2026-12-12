type Level = 'debug' | 'info' | 'warn' | 'error';
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

const PHONE = /\+?91\d{10}/g;
const HEX_SECRET = /0x[0-9a-fA-F]{64}/g;

/** Redacts phone numbers and 32-byte hex values (keys, link secrets) from any logged string. */
export function redact(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(PHONE, (m) => `+91•••••${m.slice(-3)}`).replace(HEX_SECRET, (m) => `${m.slice(0, 8)}…[redacted]`);
  }
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (/secret|token|key|password|code|cookie|authorization|attestation|signature/i.test(k)) out[k] = '[redacted]';
      else out[k] = redact(v);
    }
    return out;
  }
  return value;
}

export function makeLogger(level: Level = 'info') {
  const min = ORDER[level];
  const emit = (lvl: Level, msg: string, fields?: Record<string, unknown>) => {
    if (ORDER[lvl] < min) return;
    const line = JSON.stringify({ t: new Date().toISOString(), lvl, msg, ...(redact(fields ?? {}) as object) });
    if (lvl === 'error' || lvl === 'warn') console.error(line);
    else console.log(line);
  };
  return {
    debug: (m: string, f?: Record<string, unknown>) => emit('debug', m, f),
    info: (m: string, f?: Record<string, unknown>) => emit('info', m, f),
    warn: (m: string, f?: Record<string, unknown>) => emit('warn', m, f),
    error: (m: string, f?: Record<string, unknown>) => emit('error', m, f),
  };
}

export type Logger = ReturnType<typeof makeLogger>;
