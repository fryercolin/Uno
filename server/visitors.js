// Limits per visitor address, so one machine cannot use up the connections and tables meant for everyone.
import { BlockList, isIP } from 'node:net';

// Each address has a bucket of points for making and looking for tables. It refills one point a second.
const POINTS = 120;
const PRICES = { create: 12, join: 2 }; // a burst of 10 tables then 5 a minute, or 60 codes then 30 a minute

const local = new BlockList();
for (const [net, bits] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['127.0.0.0', 8], ['169.254.0.0', 16], ['100.64.0.0', 10]]) {
  local.addSubnet(net, bits, 'ipv4');
}
local.addAddress('::1', 'ipv6');
local.addSubnet('fc00::', 7, 'ipv6');
local.addSubnet('fe80::', 10, 'ipv6');

/** The first four groups of an IPv6 address: one home or server usually owns all of them. */
function network64(address) {
  const [head, tail = ''] = address.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const full = address.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return full.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(':');
}

/**
 * Who a request comes from, or null when that is unknown. Behind a hosting platform every socket comes from its
 * proxy, so the platform's header must be named in CLIENT_IP_HEADER. Without it, private addresses are not counted:
 * they are either a proxy speaking for many people or somebody's home network.
 */
export function visitorKey(req, header) {
  let address = req.socket.remoteAddress ?? '';
  if (header) address = String(req.headers[header] ?? '').split(',', 1)[0].trim();
  address = address.replace(/^::ffff:(?=\d+\.)/i, '').replace(/%.*$/, '');
  const family = isIP(address);
  if (!family) return null;
  if (!header && local.check(address, family === 4 ? 'ipv4' : 'ipv6')) return null;
  return family === 4 ? address : network64(address);
}

export class Visitors {
  #seen = new Map();

  constructor({ maxConnections = 40, now = () => performance.now() } = {}) {
    Object.assign(this, { maxConnections, now });
  }

  get size() { return this.#seen.size; }

  /** Counts a new connection. Returns null when this visitor already has too many. */
  enter(key) {
    if (key === null) return { afford: () => true, leave() {} };
    let visitor = this.#seen.get(key);
    if (!visitor) this.#seen.set(key, visitor = { connections: 0, points: POINTS, at: this.now() });
    if (visitor.connections >= this.maxConnections) return null;
    visitor.connections += 1;
    let here = true;
    return {
      /** Pays for a message of this type, if it has a price. */
      afford: (type) => {
        this.#refill(visitor);
        const price = Object.hasOwn(PRICES, type) ? PRICES[type] : 0;
        if (visitor.points < price) return false;
        visitor.points -= price;
        return true;
      },
      leave: () => {
        if (here) visitor.connections -= 1;
        here = false;
      },
    };
  }

  /** Forgets visitors who are gone and owe nothing. */
  sweep() {
    for (const [key, visitor] of this.#seen) {
      this.#refill(visitor);
      if (visitor.connections === 0 && visitor.points >= POINTS) this.#seen.delete(key);
    }
  }

  #refill(visitor) {
    const now = this.now();
    visitor.points = Math.min(POINTS, visitor.points + (now - visitor.at) / 1000);
    visitor.at = now;
  }
}
