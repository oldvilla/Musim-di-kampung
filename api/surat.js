/* Musim di Kampung: letters from players to the maker. The game posts one here; statistik.html reads, marks and deletes them.
   Uses the same settings in Vercel as api/pemain.js (the Upstash Redis address and token, and STAT_KATA). Nothing new to set. */
const crypto = require('crypto');
const E = process.env, cari = (...l) => { for (const n of l) { if (E[n]) return E[n]; const k = Object.keys(E).find(q => q.endsWith('_' + n)); if (k && E[k]) return E[k] } return '' };
const url = () => cari('KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL').trim(), kunci = () => cari('KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN').trim();
const sha = x => crypto.createHash('sha256').update(String(x)).digest();
const SURAT = 'kampung:surat', MAKS = 3000, HAD_PERANTI = 3, HAD_ALAMAT = 30;

async function redis(isi) {
  const r = await fetch(url().replace(/\/$/, ''), { method: 'POST', headers: { authorization: 'Bearer ' + kunci(), 'content-type': 'application/json' }, body: JSON.stringify(isi) });
  if (!r.ok) throw new Error('redis ' + r.status);
  const q = await r.json(); if (q.error) throw new Error(q.error);
  return q.result;
}
/* one trip: 1 = stored, 2 = this device or address has sent enough today, 3 = the box is full */
const SKRIP = `if redis.call('HLEN',KEYS[1])>=tonumber(ARGV[3]) then return 3 end
if tonumber(redis.call('GET',KEYS[2]) or '0')>=tonumber(ARGV[4]) or tonumber(redis.call('GET',KEYS[3]) or '0')>=tonumber(ARGV[5]) then return 2 end
for i=2,3 do if redis.call('INCR',KEYS[i])==1 then redis.call('EXPIRE',KEYS[i],86400) end end
redis.call('HSET',KEYS[1],ARGV[1],ARGV[2]) return 1`;
const int = (v, m) => Math.max(0, Math.min(m, Math.floor(+v) || 0));
const baris = (x, n) => [...String(x || '').normalize('NFC').replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, n).join('');
const isiS = x => [...String(x || '').normalize('NFC').replace(/\r\n?/g, '\n').replace(/[^\P{C}\n\u200d]/gu, '').replace(/\n{3,}/g, '\n\n').trim()].slice(0, 500).join('');

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store'); res.setHeader('access-control-allow-origin', '*');
  const sedia = !!(url() && kunci());
  if (req.method == 'OPTIONS') { res.setHeader('access-control-allow-methods', 'GET, POST'); return res.status(204).end() }
  if ('siap' in (req.query || {})) return res.status(200).json({ siap: sedia ? 1 : 0 });
  let q = null;
  if (req.method == 'POST') {
    try { q = req.body; if (typeof q == 'string') { if (q.length > 6000) throw 0; q = JSON.parse(q) } if (!q || typeof q != 'object') throw 0 } catch (e) { return res.status(400).json({ ralat: 'DATA' }) }
    if (!q.buat) {
      if (!sedia) return res.status(503).json({ ralat: 'BELUM_SEDIA' });
      const m = isiS(q.m); if (!/^[0-9a-f]{32}$/.test(q.i) || m.length < 3) return res.status(400).json({ ralat: 'DATA' });
      const t = Date.now(), isi = { j: int(q.j, 2), m, n: baris(q.n, 16), h: int(q.h, 99999), v: baris(q.v, 20), d: baris(q.d, 40), p: ['web', 'app', 'itch'].includes(q.p) ? q.p : 'web', b: q.b == 'en' ? 'en' : 'ms', t };
      /* device and address are only used, scrambled, to count letters for one day */
      const had = (a, x) => 'kampung:surat-had:' + a + sha(x + kunci()).toString('hex').slice(0, 20);
      try {
        const r = await redis(['EVAL', SKRIP, '3', SURAT, had('p', q.i), had('a', (req.headers['x-forwarded-for'] || '').split(',')[0].trim()), t.toString(36) + crypto.randomBytes(5).toString('hex'), JSON.stringify(isi), String(MAKS), String(HAD_PERANTI), String(HAD_ALAMAT)]);
        return r == 1 ? res.status(200).json({ ok: 1 }) : res.status(429).json({ ralat: r == 2 ? 'HAD' : 'PENUH' });
      } catch (e) { console.error(e.message); return res.status(502).json({ ralat: 'GAGAL' }) }
    }
  }
  /* from here on, only the dashboard */
  const kata = E.STAT_KATA || '';
  let beri = ''; try { beri = decodeURIComponent(req.headers['x-kata'] || '') } catch (e) {}
  if (kata.length < 8 || !crypto.timingSafeEqual(sha(beri), sha(kata))) { await new Promise(r => setTimeout(r, 700)); return res.status(401).json({ ralat: 'KATA_SALAH' }) }
  if (!sedia) return res.status(503).json({ ralat: 'BELUM_SEDIA' });
  try {
    if (q) {
      if (!/^[0-9a-z]{12,30}$/.test(q.k)) return res.status(400).json({ ralat: 'DATA' });
      if (q.buat == 'padam') await redis(['HDEL', SURAT, q.k]);
      else if (q.buat == 'baca') { const a = await redis(['HGET', SURAT, q.k]); if (a) { const o = JSON.parse(a); o.r = q.r ? 1 : 0; await redis(['HSET', SURAT, q.k, JSON.stringify(o)]) } }
      else return res.status(400).json({ ralat: 'DATA' });
      return res.status(200).json({ ok: 1 });
    }
    const l = await redis(['HGETALL', SURAT]) || [], s = [];
    for (let i = 0; i < l.length; i += 2) try { s.push({ k: l[i], ...JSON.parse(l[i + 1]) }) } catch (e) {}
    res.status(200).json({ surat: s.sort((a, b) => b.t - a.t) });
  } catch (e) { console.error(e.message); res.status(502).json({ ralat: 'GAGAL' }) }
};
