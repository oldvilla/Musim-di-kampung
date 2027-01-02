/* Musim di Kampung: the scoreboard for the evening games. Players who join send a nickname and their score; everybody can read the boards.
   Uses the same settings in Vercel as api/pemain.js (the Upstash Redis address and token, and STAT_KATA). Nothing new to set. */
const crypto = require('crypto');
const E = process.env, cari = (...l) => { for (const n of l) { if (E[n]) return E[n]; const k = Object.keys(E).find(q => q.endsWith('_' + n)); if (k && E[k]) return E[k] } return '' };
const url = () => cari('KV_REST_API_URL', 'UPSTASH_REDIS_REST_URL').trim(), kunci = () => cari('KV_REST_API_TOKEN', 'UPSTASH_REDIS_REST_TOKEN').trim();
const sha = x => crypto.createHash('sha256').update(String(x)).digest();
/* the most anyone can honestly reach in each game; anything above is refused */
const HAD = { sraga: 302, galah: 60, gasing: 60, lastik: 130 }, G = Object.keys(HAD), NAMA = 'kampung:juara:nama', SEKAT = 'kampung:juara:sekat';
/* weeks begin on Monday, Malaysian time */
const minggu = t => Math.floor((Math.floor((t + 288e5) / 864e5) + 3) / 7), semua = g => 'kampung:juara:s:' + g, mg = (g, t) => `kampung:juara:m${minggu(t)}:` + g;

async function redis(isi) {
  const r = await fetch(url().replace(/\/$/, ''), { method: 'POST', headers: { authorization: 'Bearer ' + kunci(), 'content-type': 'application/json' }, body: JSON.stringify(isi) });
  if (!r.ok) throw new Error('redis ' + r.status);
  const q = await r.json(); if (q.error) throw new Error(q.error);
  return q.result;
}
/* KEYS: flood counter, blocked, names, boards...   ARGV: player, name, one score per board. 1 = done, 2 = too many requests, 3 = blocked */
const TULIS = `local r=redis.call('INCR',KEYS[1]) if r==1 then redis.call('EXPIRE',KEYS[1],600) end if r>90 then return 2 end
if redis.call('HEXISTS',KEYS[2],ARGV[1])==1 then return 3 end
redis.call('HSET',KEYS[3],ARGV[1],ARGV[2])
for i=4,#KEYS do local s=tonumber(ARGV[i-1]) local a=redis.call('ZSCORE',KEYS[i],ARGV[1])
if not a or math.floor(s)>math.floor(tonumber(a)) then redis.call('ZADD',KEYS[i],ARGV[i-1],ARGV[1]) end
if string.find(KEYS[i],':m%d') then redis.call('EXPIRE',KEYS[i],1814400) end end return 1`;
/* KEYS: board, names   ARGV: player, how many */
const BACA = `local l=redis.call('ZREVRANGE',KEYS[1],0,tonumber(ARGV[2])-1,'WITHSCORES') local o={}
for i=1,#l,2 do o[#o+1]={l[i],redis.call('HGET',KEYS[2],l[i]) or '',l[i+1]} end
local r=redis.call('ZREVRANK',KEYS[1],ARGV[1]) local s=redis.call('ZSCORE',KEYS[1],ARGV[1])
return cjson.encode({l=o,j=redis.call('ZCARD',KEYS[1]),r=r and r+1 or 0,s=s or '0'})`;
/* rude words, in any spelling tricks, never reach the board */
const KASAR = 'pukimak,kimak,puki,pantat,konek,lancau,cibai,cipap,sundal,jalang,pelacur,haramjadah,bangang,celaka,burit,butoh,babi,anjing,setan,fuck,fuk,shit,bitch,cunt,nigg,pussy,porn,nazi,hitler,slut,whore,fagot,rapist,oldvilla'.split(','), SEORANG = 'sial,sialan,kote,bodoh,sex,sexy,seks,dick,cock,rape,admin,anal'.split(',');
const kemas = x => x.toLowerCase().normalize('NFKD').replace(/[@4]/g, 'a').replace(/3/g, 'e').replace(/[1!|]/g, 'i').replace(/0/g, 'o').replace(/[5$]/g, 's').replace(/7/g, 't').replace(/[^a-z ]/g, '').replace(/(.)\1+/g, '$1');
const kasar = n => { const k = kemas(n), p = k.replace(/ /g, ''), s = w => w.replace(/(.)\1+/g, '$1'); return KASAR.some(w => p.includes(s(w))) || k.split(' ').some(w => SEORANG.includes(w)) };
const bersih = x => [...String(x || '').normalize('NFC').replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim()].slice(0, 16).join('');

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store'); res.setHeader('access-control-allow-origin', '*');
  const sedia = !!(url() && kunci());
  if (req.method == 'OPTIONS') { res.setHeader('access-control-allow-methods', 'GET, POST'); return res.status(204).end() }
  if ('siap' in (req.query || {})) return res.status(200).json({ siap: sedia ? 1 : 0 });
  let q = null;
  if (req.method == 'POST') {
    try { q = req.body; if (typeof q == 'string') { if (q.length > 800) throw 0; q = JSON.parse(q) } if (!q || typeof q != 'object') throw 0 } catch (e) { return res.status(400).json({ ralat: 'DATA' }) }
    if (!q.buat) {
      if (!sedia) return res.status(503).json({ ralat: 'BELUM_SEDIA' });
      /* the board only ever holds a scrambled form of the player's own code */
      const ada = /^[0-9a-f]{32}$/.test(q.i), id = ada ? sha('juara' + q.i).toString('hex').slice(0, 24) : '-', t = Date.now();
      try {
        if (q.baca) {
          if (!HAD[q.baca]) return res.status(400).json({ ralat: 'DATA' });
          const o = JSON.parse(await redis(['EVAL', BACA, '2', q.t == 's' ? semua(q.baca) : mg(q.baca, t), NAMA, id, '10']));
          return res.status(200).json({ l: (Array.isArray(o.l) ? o.l : []).map(a => ({ n: a[1] || '', m: Math.floor(a[2]), ...(a[0] == id ? { s: 1 } : {}) })), j: o.j, r: o.r, m: Math.floor(o.s) });
        }
        if (!ada) return res.status(400).json({ ralat: 'DATA' });
        if (q.x) { for (const g of G) for (const k of [semua(g), mg(g, t), mg(g, t - 6048e5)]) await redis(['ZREM', k, id]); await redis(['HDEL', NAMA, id]); return res.status(200).json({ ok: 1 }) }
        const n = bersih(q.n), buruk = kasar(n), kn = [], sk = [], sah = (g, m) => HAD[g] && Number.isInteger(m) && m > 0 && m <= HAD[g], nilai = m => String(m + 1 - t / 1e13);   /* equal scores: whoever got there first stays ahead */
        if (q.g != null) { if (!sah(q.g, q.m)) return res.status(400).json({ ralat: 'DATA' }); kn.push(semua(q.g), mg(q.g, t)); sk.push(nilai(q.m), nilai(q.m)) }
        else for (const g of G) if (q.rk && sah(g, q.rk[g])) { kn.push(semua(g)); sk.push(nilai(q.rk[g])) }
        const ip = sha((req.headers['x-forwarded-for'] || '').split(',')[0].trim() + kunci()).toString('hex').slice(0, 20);
        const r = await redis(['EVAL', TULIS, String(3 + kn.length), 'kampung:juara-had:' + ip, SEKAT, NAMA, ...kn, id, buruk ? '' : n, ...sk]);
        if (r != 1) return res.status(r == 2 ? 429 : 403).json({ ralat: r == 2 ? 'HAD' : 'SEKAT' });
        let k = {}; if (q.g != null) { const o = JSON.parse(await redis(['EVAL', BACA, '2', mg(q.g, t), NAMA, id, '0'])); k = { r: o.r, j: o.j } }
        return res.status(200).json({ ok: 1, nama: buruk ? 0 : 1, ...k });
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
      if (!/^[0-9a-f]{24}$/.test(q.k)) return res.status(400).json({ ralat: 'DATA' });
      if (q.buat == 'buka') await redis(['HDEL', SEKAT, q.k]);
      else if (q.buat == 'padam' || q.buat == 'sekat') {
        const t = Date.now(); if (q.buat == 'sekat') await redis(['HSET', SEKAT, q.k, await redis(['HGET', NAMA, q.k]) || 'Pemain']);
        for (const g of G) for (const k of [semua(g), mg(g, t), mg(g, t - 6048e5)]) await redis(['ZREM', k, q.k]); await redis(['HDEL', NAMA, q.k]);
      } else return res.status(400).json({ ralat: 'DATA' });
      return res.status(200).json({ ok: 1 });
    }
    const papan = {}; for (const g of G) { const o = JSON.parse(await redis(['EVAL', BACA, '2', semua(g), NAMA, '-', '50'])); papan[g] = { j: o.j, l: (Array.isArray(o.l) ? o.l : []).map(a => ({ k: a[0], n: a[1] || '', m: Math.floor(a[2]) })) } }
    const s = await redis(['HGETALL', SEKAT]) || [], sekat = []; for (let i = 0; i < s.length; i += 2) sekat.push({ k: s[i], n: s[i + 1] });
    res.status(200).json({ papan, sekat });
  } catch (e) { console.error(e.message); res.status(502).json({ ralat: 'GAGAL' }) }
};
