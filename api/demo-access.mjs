import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// SHA-256 verifier of a randomly generated invitation. The invitation is shared in the
// URL fragment and exchanged in a same-origin POST, so it stays out of request URLs.
const inviteDigest = Buffer.from('79bdfe1775fd775bc1a4b159da8b6b0e898dc82b89c9e84634e4965e5f4ddc7c', 'hex');
const duration = 14 * 24 * 60 * 60;

export function createDemoAccess({ localDemo, modelKey, secure }) {
  const key = modelKey ? createHmac('sha256', modelKey).update('pass-demo-session-v1').digest() : randomBytes(32);
  const sign = payload => createHmac('sha256', key).update(payload).digest();
  return {
    session(request) {
      const cookie = request.headers.get('cookie') ?? '';
      const match = /(?:^|;\s*)pass_demo_chat=([a-f0-9]{32})\.(\d{10})\.([a-f0-9]{64})(?=;|$)/.exec(cookie);
      if (!match || Number(match[2]) <= Math.floor(Date.now() / 1000)) return null;
      return timingSafeEqual(Buffer.from(match[3], 'hex'), sign(`${match[1]}.${match[2]}`)) ? match[1] : null;
    },
    start(invite) {
      if (!localDemo && (typeof invite !== 'string' || !/^[\w-]{32}$/.test(invite) ||
        !timingSafeEqual(createHash('sha256').update(invite).digest(), inviteDigest))) return null;
      const payload = `${randomBytes(16).toString('hex')}.${Math.floor(Date.now() / 1000) + duration}`;
      return `pass_demo_chat=${payload}.${sign(payload).toString('hex')}; Max-Age=${duration}; Path=/api/demo; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
    },
  };
}
