type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export function logger(channel: string) {
  const base = (level: LogLevel, msg: string, meta?: Record<string, unknown>) => {
    const time = new Date().toISOString();
    if (meta && Object.keys(meta).length) {
      // Avoid printing undefined values
      const safeMeta = Object.fromEntries(Object.entries(meta).filter(([_, v]) => v !== undefined));
      // eslint-disable-next-line no-console
      console.log(JSON.stringify({ time, level, channel, msg, ...safeMeta }));
    } else {
      // eslint-disable-next-line no-console
      console.log(JSON.stringify({ time, level, channel, msg }));
    }
  };
  return {
    debug: (msg: string, meta?: Record<string, unknown>) => base('debug', msg, meta),
    info: (msg: string, meta?: Record<string, unknown>) => base('info', msg, meta),
    warn: (msg: string, meta?: Record<string, unknown>) => base('warn', msg, meta),
    error: (msg: string, meta?: Record<string, unknown>) => base('error', msg, meta),
  };
}
