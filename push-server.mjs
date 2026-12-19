import { createECDH, createHash, createHmac, ECDH, randomBytes } from 'node:crypto';
import webPush from 'web-push';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const pushHosts = [
  'fcm.googleapis.com', 'updates.push.services.mozilla.com',
  'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com',
];
const removeDevice = `local value=redis.call('GET',KEYS[1])
if value then
  local device=cjson.decode(value)
  if device.actor==ARGV[1] and device.subscription.endpoint==ARGV[2] then
    return redis.call('DEL',KEYS[1])
  end
end
return 0`;

function validKey(value, size) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value) &&
    Buffer.from(value, 'base64url').length === size;
}

export function normalizeSubscription(input) {
  if (typeof input?.endpoint !== 'string' || input.endpoint.length > 2048 ||
      !validKey(input.keys?.p256dh, 65) || !validKey(input.keys?.auth, 16)) return null;
  try {
    const endpoint = new URL(input.endpoint);
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.port || endpoint.hash ||
        !pushHosts.some(host => endpoint.hostname === host || endpoint.hostname.endsWith('.' + host))) return null;
    const publicKey = Buffer.from(input.keys.p256dh, 'base64url');
    if (publicKey[0] !== 4) return null;
    ECDH.convertKey(publicKey, 'prime256v1');
    return { endpoint: endpoint.href, keys: { p256dh: input.keys.p256dh, auth: input.keys.auth } };
  } catch { return null; }
}

export function createSignaturePush({ origin, redis, service, seed = process.env.TAMANO_PUSH_SEED,
  sender = (subscription, payload, options) => webPush.sendNotification(subscription, payload, options) }) {
  if (!redis || !service || !origin.startsWith('https:')) return null;
  const prefix = 'tamano:push:' + origin + ':';
  let keyPromise;
  async function loadVapid() {
    let stored = await redis('GET', prefix + 'vapid');
    if (!stored) {
      const candidate = seed && Buffer.from(seed, 'base64').length === 32 ? seed : randomBytes(32).toString('base64');
      stored = await redis('SET', prefix + 'vapid', candidate, 'NX') ? candidate : await redis('GET', prefix + 'vapid');
    }
    const entropy = Buffer.from(stored || '', 'base64');
    if (entropy.length !== 32) throw new Error('VAPID_SEED_UNAVAILABLE');
    const key = createECDH('prime256v1');
    for (let index = 0; ; index++) {
      try {
        key.setPrivateKey(createHmac('sha256', entropy).update('DJ TAMANO signature push VAPID v1:' + index).digest());
        break;
      } catch (error) {
        if (error.code !== 'ERR_CRYPTO_INVALID_KEYTYPE' && error.code !== 'ERR_CRYPTO_ECDH_INVALID_PRIVATE_KEY') throw error;
      }
    }
    const scalar = key.getPrivateKey();
    // OpenSSL may omit leading zero bytes from the private scalar.
    const privateKey = Buffer.concat([Buffer.alloc(32 - scalar.length), scalar]).toString('base64url');
    return { subject: origin, publicKey: key.getPublicKey().toString('base64url'), privateKey };
  }
  const vapid = () => keyPromise ??= loadVapid().catch(error => {
    keyPromise = undefined;
    throw error;
  });
  const deviceKey = prefix + 'device';
  const device = async () => {
    const value = await redis('GET', deviceKey);
    return value ? JSON.parse(value) : null;
  };
  const disable = (actor, endpoint) => redis('EVAL', removeDevice, 1, deviceKey, actor, endpoint);

  async function settings(actor) {
    const [current, { publicKey }] = await Promise.all([device(), vapid()]);
    return {
      available: true, publicKey, enrolled: Boolean(current),
      endpointHash: current?.actor === actor ? createHash('sha256').update(current.subscription.endpoint).digest('hex') : null,
    };
  }

  async function enable(actor, subscription) {
    await redis('SET', deviceKey, JSON.stringify({ actor, subscription }));
  }

  async function notify(verify) {
    const current = await device();
    const subscription = normalizeSubscription(current?.subscription);
    if (!subscription || !uuid.test(current.actor)) return;
    const notification = await verify(current.actor);
    if (!notification) return;
    const latest = await device();
    if (latest?.actor !== current.actor || latest.subscription?.endpoint !== subscription.endpoint) return;
    const vapidDetails = await vapid();
    if (!await redis('SET', prefix + 'sent:' + notification.key, '1', 'NX', 'EX', 30 * 24 * 60 * 60)) return;
    const topic = createHash('sha256').update(notification.key).digest('base64url').slice(0, 32);
    try {
      await sender(subscription, JSON.stringify(notification.payload), {
        vapidDetails, TTL: 24 * 60 * 60, urgency: 'high', topic, timeout: 5000,
      });
    } catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) await disable(current.actor, subscription.endpoint);
      else console.error('CRM push was not confirmed');
    }
  }

  async function signed(contractId) {
    if (!uuid.test(contractId || '')) return;
    return notify(async actor => {
      // This service-only RPC also verifies the manager's current allowlist membership.
      const { data, error } = await service.rpc('tamano_signing', {
        p_action: 'supplier_info', p: { actor, contract: contractId },
      });
      if (error || !Number.isInteger(data?.version)) return null;
      return { key: contractId + ':' + data.version, payload: { contractId, version: data.version } };
    });
  }

  async function quoteAccepted(quoteId) {
    if (!uuid.test(quoteId || '')) return;
    return notify(async actor => {
      const { data, error } = await service.rpc('crm_quote_push_allowed', { p_actor: actor, p_id: quoteId });
      return !error && data === true ? { key: 'quote:' + quoteId, payload: { quoteId } } : null;
    });
  }
  async function review(id,kind) {
    return notify(async actor=>{
      const {data,error}=await service.rpc('tamano_reviews',{op:'verify',p:{actor,id,kind}});
      return !error && data===true ? {key:'review:'+kind+':'+id,payload:{review:id,kind}} : null;
    });
  }
  async function music(eventId, key, due) {
    if (!uuid.test(eventId)) return;
    return notify(async actor => {
      const {data,error}=await service.rpc('music_push_allowed',{p_actor:actor});
      return !error && data === true ? {key:'music:'+eventId+':'+key,payload:{music:eventId,due}} : null;
    });
  }
  return { settings, enable, disable, signed, quoteAccepted, review, music };
}
