/* Musim di Kampung: the list of players. The game posts a short record here; statistik.html reads them all.
   Runs on Vercel, no packages needed. Settings (Vercel > Settings > Environment Variables), never in this file:
   KV_REST_API_URL, KV_REST_API_TOKEN  filled in by Vercel when the Upstash Redis database is connected
   STAT_KATA                           the dashboard password, the same one api/statistik.js uses */
const crypto = require('crypto');
const E = process.env, cari = (...l) => { for (const n of l) { if (E[n]) return E[n]; const k = Object.keys(E).find(q => q.endsWith('_' + n)); if (k && E[k]) return E[k] } return '' };
const url = () => cari('KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL').trim(), kunci = () => cari('KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN').trim();
const sha = x => crypto.createHash('sha256').update(String(x)).digest();
const PEMAIN = 'kampung:pemain', MULA = 'kampung:mula', MAKS = 50000;
let simpan = null;

async function redis(laluan, isi) {
  const r = await fetch(url().replace(/\/$/, '') + laluan, { method: 'POST', headers: { authorization: 'Bearer ' + kunci(), 'content-type': 'application/json' }, body: JSON.stringify(isi) });
  if (!r.ok) throw new Error('redis ' + r.status);
  return r.json();
}
/* one trip: hold back a flood from one address, note the first day, then store the newest record */
const SKRIP = `local r=redis.call('INCR',KEYS[3]) if r==1 then redis.call('EXPIRE',KEYS[3],600) end if r>120 then return 0 end
if redis.call('HEXISTS',KEYS[1],ARGV[1])==0 then if redis.call('HLEN',KEYS[1])>=tonumber(ARGV[4]) then return 0 end redis.call('HSET',KEYS[2],ARGV[1],ARGV[3]) end
redis.call('HSET',KEYS[1],ARGV[1],ARGV[2]) return 1`;
const int = (v, m) => Math.max(0, Math.min(m, Math.floor(+v) || 0));
const nama = x => [...String(x || '').normalize('NFC').replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, 16).join('');

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store'); res.setHeader('access-control-allow-origin', '*');
  const sedia = !!(url() && kunci());
  if (req.method == 'OPTIONS') { res.setHeader('access-control-allow-methods', 'GET, POST'); return res.status(204).end() }
  if (req.method == 'POST') {
    if (!sedia) return res.status(503).json({ ralat: 'BELUM_SEDIA' });
    let q = req.body; try { if (typeof q == 'string') { if (q.length > 600) throw 0; q = JSON.parse(q) } if (!q || !/^[0-9a-f]{32}$/.test(q.i)) throw 0 } catch (e) { return res.status(400).json({ ralat: 'DATA' }) }
    try {
      if (q.x) { await redis('/pipeline', [['HDEL', PEMAIN, q.i], ['HDEL', MULA, q.i]]); return res.status(200).json({ ok: 1 }) }
      const t = Date.now(), isi = { n: nama(q.n), h: int(q.h, 99999), d: int(q.d, 1e9), s: int(q.s, 2), l: int(q.l, 1), ...(q.o == null ? {} : { o: int(q.o, 100) }), m: int(q.m, 1e7), p: ['web', 'app', 'itch'].includes(q.p) ? q.p : 'web', b: q.b == 'en' ? 'en' : 'ms', t };
      /* the address is only used, scrambled, to count requests for ten minutes */
      const ip = sha((req.headers['x-forwarded-for'] || '').split(',')[0].trim() + kunci()).toString('hex').slice(0, 20);
      const r = await redis('', ['EVAL', SKRIP, '3', PEMAIN, MULA, 'kampung:had:' + ip, q.i, JSON.stringify(isi), String(t), String(MAKS)]);
      return res.status(r.result ? 200 : 429).json({ ok: r.result });
    } catch (e) { console.error(e.message); return res.status(502).json({ ralat: 'GAGAL' }) }
  }
  if ('siap' in (req.query || {})) return res.status(200).json({ siap: sedia ? 1 : 0 });
  const kata = E.STAT_KATA || '';
  let beri = ''; try { beri = decodeURIComponent(req.headers['x-kata'] || '') } catch (e) {}
  if (kata.length < 8 || !crypto.timingSafeEqual(sha(beri), sha(kata))) { await new Promise(r => setTimeout(r, 700)); return res.status(401).json({ ralat: 'KATA_SALAH' }) }
  if (!sedia) return res.status(503).json({ ralat: 'BELUM_SEDIA' });
  try {
    if (!simpan || Date.now() - simpan.masa > 20000) {
      const [a, b] = await redis('/pipeline', [['HGETALL', PEMAIN], ['HGETALL', MULA]]);
      if (a.error || b.error) throw new Error(a.error || b.error);
      const obj = l => { const o = {}; for (let i = 0; i < l.length; i += 2) o[l[i]] = l[i + 1]; return o }, P = obj(a.result || []), M = obj(b.result || []);
      simpan = { masa: Date.now(), pemain: Object.keys(P).map(k => { try { return { ...JSON.parse(P[k]), f: +M[k] || 0 } } catch (e) { return null } }).filter(Boolean) };
    }
    res.status(200).json(simpan);
  } catch (e) { console.error(e.message); res.status(502).json({ ralat: 'GAGAL' }) }
};
