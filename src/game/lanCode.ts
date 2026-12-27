/**
 * Compact codes for offline Wi-Fi pairing. A data-channel SDP is mostly fixed text,
 * so only the parts that differ are packed and the rest is rebuilt on the other side.
 */

const ICE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const INVALID = 'That code is not valid. Check it was copied in full.';
const UUID = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})\.local$/i;
const IPV4 = /^(\d{1,3}\.){3}\d{1,3}$/;

const line = (sdp: string, key: string) => {
  const found = sdp.split(/\r?\n/).find(l => l.startsWith(`a=${key}:`));
  if (!found) throw new Error('This browser could not make a Wi-Fi code.');
  return found.slice(key.length + 3).trim();
};

/** ufrag and password only use 64 characters, so four of them fit in three bytes. */
function packText(text: string, out: number[]) {
  out.push(text.length);
  let bits = 0;
  let n = 0;
  for (const ch of text) {
    bits = (bits << 6) | ICE.indexOf(ch);
    n += 6;
    if (n >= 8) out.push((bits >> (n -= 8)) & 255);
    bits &= 63;
  }
  if (n) out.push((bits << (8 - n)) & 255);
}

export function encodeSDP(sdp: string): string {
  const setup = line(sdp, 'setup');
  const out: number[] = [setup === 'actpass' ? 0 : setup === 'active' ? 1 : 2];
  packText(line(sdp, 'ice-ufrag'), out);
  packText(line(sdp, 'ice-pwd'), out);
  const print = line(sdp, 'fingerprint').split(' ')[1].split(':');
  out.push(...print.map(h => parseInt(h, 16)));

  let count = 0;
  for (const m of sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gim)) {
    const [, address, port] = m;
    const uuid = UUID.exec(address);
    if (uuid) {
      const hex = uuid.slice(1).join('');
      out.push(1);
      for (let i = 0; i < 32; i += 2) out.push(parseInt(hex.slice(i, i + 2), 16));
    } else if (IPV4.test(address)) {
      out.push(2, ...address.split('.').map(Number));
    } else continue;
    out.push(Number(port) >> 8, Number(port) & 255);
    if (++count === 3) break;
  }
  if (!count) throw new Error('No Wi-Fi address found. Connect to Wi-Fi or a hotspot, then try again.');

  return btoa(String.fromCharCode(...out)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeSDP(code: string): string {
  let bytes: number[];
  try {
    const b = code.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    bytes = Array.from(atob(b), c => c.charCodeAt(0));
  } catch {
    throw new Error(INVALID);
  }
  let at = 0;
  const take = (n: number) => {
    if (at + n > bytes.length) throw new Error(INVALID);
    return bytes.slice(at, (at += n));
  };
  const text = () => {
    const length = take(1)[0];
    let bits = 0;
    let n = 0;
    let result = '';
    for (const byte of take(Math.ceil((length * 6) / 8))) {
      bits = (bits << 8) | byte;
      n += 8;
      while (n >= 6 && result.length < length) result += ICE[(bits >> (n -= 6)) & 63];
      bits &= (1 << n) - 1;
    }
    return result;
  };
  const hex = (b: number) => b.toString(16).padStart(2, '0');

  const setup = ['actpass', 'active', 'passive'][take(1)[0]];
  if (!setup) throw new Error(INVALID);
  const ufrag = text();
  const pwd = text();
  const print = take(32).map(b => hex(b).toUpperCase()).join(':');

  const candidates: string[] = [];
  while (at < bytes.length) {
    const kind = take(1)[0];
    let address: string;
    if (kind === 1) {
      const h = take(16).map(hex).join('');
      address = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}.local`;
    } else if (kind === 2) address = take(4).join('.');
    else throw new Error(INVALID);
    const [hi, lo] = take(2);
    const i = candidates.length;
    candidates.push(`a=candidate:${i + 1} 1 udp ${2122260223 - i} ${address} ${(hi << 8) | lo} typ host`);
  }
  if (!candidates.length) throw new Error(INVALID);

  return [
    'v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
    `a=ice-ufrag:${ufrag}`, `a=ice-pwd:${pwd}`, `a=fingerprint:sha-256 ${print}`,
    `a=setup:${setup}`, 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144',
    ...candidates, '',
  ].join('\r\n');
}
