import { randomBytes } from 'node:crypto';

export function sessionStore(namespace, redis) {
  if (!redis) {
    const entries = new Map();
    const locks = new Map();
    return {
      async get(id) {
        const entry = entries.get(id);
        if (entry?.expires > Date.now()) return entry.value;
        entries.delete(id);
      },
      async set(id, value, ttl) {
        const entry = { value, expires: Date.now() + ttl };
        entries.set(id, entry);
        const timer = setTimeout(() => {
          if (entries.get(id) === entry) entries.delete(id);
        }, ttl);
        timer.unref();
      },
      async delete(id) { entries.delete(id); },
      async refresh(id, action) {
        const next = (locks.get(id) ?? Promise.resolve()).catch(() => {}).then(action);
        locks.set(id, next);
        try { return await next; }
        finally { if (locks.get(id) === next) locks.delete(id); }
      },
    };
  }

  const key = id => namespace + ':' + id;
  return {
    async get(id) {
      if (!id) return;
      const value = await redis('GET', key(id));
      return value == null ? undefined : JSON.parse(value);
    },
    async set(id, value, ttl) { await redis('SET', key(id), JSON.stringify(value), 'PX', ttl); },
    async delete(id) { if (id) await redis('DEL', key(id)); },
    async refresh(id, action) {
      const lock = key('refresh:' + id);
      const owner = randomBytes(16).toString('hex');
      const deadline = Date.now() + 12000;
      while (Date.now() < deadline) {
        if (await redis('SET', lock, owner, 'NX', 'PX', 16000)) {
          try { return await action(); }
          finally {
            await redis('EVAL', "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end", 1, lock, owner);
          }
        }
        await new Promise(resolve => setTimeout(resolve, 200));
      }
      throw new Error('SESSION_REFRESH_TIMEOUT');
    },
  };
}

export function redisClient(url, token) {
  const endpoint = new URL(url);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
      endpoint.pathname !== '/' || endpoint.search || endpoint.hash || !token) throw new Error('Invalid Redis configuration');
  return async (...command) => {
    const response = await fetch(endpoint, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    });
    if (!response.ok) throw new Error('SESSION_STORE_FAILED');
    const data = await response.json();
    if (data.error) throw new Error('SESSION_STORE_FAILED');
    return data.result;
  };
}
