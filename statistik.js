/* Musim di Kampung: reads Google Analytics for statistik.html. Runs on Vercel, no packages needed.
   Settings (Vercel > Settings > Environment Variables), never in this file:
   GA_PROPERTY_ID  numbers only, from Analytics > Admin > Property details
   GA_KUNCI_JSON   the whole service-account key file
   STAT_KATA       the password for the dashboard, 8 characters or more */
const crypto = require('crypto');
const b64 = x => Buffer.from(x).toString('base64url');
let token = null, simpan = null;

async function dapatToken(k) {
  const t = Math.floor(Date.now() / 1000);
  if (token && token.exp - 120 > t) return token.v;
  const isi = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64(JSON.stringify({ iss: k.client_email, scope: 'https://www.googleapis.com/auth/analytics.readonly', aud: 'https://oauth2.googleapis.com/token', iat: t, exp: t + 3600 }));
  const tanda = crypto.sign('RSA-SHA256', Buffer.from(isi), k.private_key).toString('base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: isi + '.' + tanda }) });
  if (!r.ok) throw Object.assign(new Error('token'), { kod: 'KUNCI_DITOLAK' });
  token = { v: (await r.json()).access_token, exp: t + 3600 };
  return token.v;
}

/* rows as plain objects, whatever order the columns come in */
const baris = r => (r.rows || []).map(q => {
  const o = {};
  (r.dimensionHeaders || []).forEach((h, i) => o[h.name] = q.dimensionValues[i].value);
  (r.metricHeaders || []).forEach((h, i) => o[h.name] = +q.metricValues[i].value);
  return o;
});
const BUKA = 'page_view', MULA = 'mula_main', DUIT = 'duit_pemain', JULAT = [['hari', 'today'], ['h7', '6daysAgo'], ['h28', '27daysAgo'], ['semua', '2020-01-01']];

async function ambil(id, k) {
  const v = await dapatToken(k), url = `https://analyticsdata.googleapis.com/v1beta/properties/${id}:`;
  const minta = async (cara, isi) => {
    const r = await fetch(url + cara, { method: 'POST', headers: { authorization: 'Bearer ' + v, 'content-type': 'application/json' }, body: JSON.stringify(isi) });
    if (!r.ok) throw Object.assign(new Error('ga ' + r.status), { kod: r.status == 403 ? 'TIADA_AKSES' : r.status == 429 ? 'HAD_GOOGLE' : 'GOOGLE_' + r.status });
    return r.json();
  };
  const acara = { filter: { fieldName: 'eventName', inListFilter: { values: [BUKA, MULA] } } }, dateRanges = JULAT.map(([name, startDate]) => ({ name, startDate, endDate: 'today' }));
  const duit = { filter: { fieldName: 'eventName', stringFilter: { value: DUIT } } };
  const h28 = [{ startDate: '27daysAgo', endDate: 'today' }];
  const [B, a, m, e] = await Promise.all([
    minta('batchRunReports', { requests: [
      { dateRanges, dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }], dimensionFilter: acara },
      { dateRanges, metrics: [{ name: 'totalUsers' }] },
      { dateRanges: h28, dimensions: [{ name: 'date' }, { name: 'eventName' }], metrics: [{ name: 'eventCount' }], dimensionFilter: acara, limit: '200' },
      { dateRanges, metrics: [{ name: 'eventValue' }], dimensionFilter: duit },
      { dateRanges: h28, dimensions: [{ name: 'date' }], metrics: [{ name: 'eventValue' }], dimensionFilter: duit }] }),
    minta('runRealtimeReport', { minuteRanges: [{ name: 'm30', startMinutesAgo: 29, endMinutesAgo: 0 }, { name: 'm5', startMinutesAgo: 4, endMinutesAgo: 0 }], metrics: [{ name: 'activeUsers' }] }),
    minta('runRealtimeReport', { dimensions: [{ name: 'minutesAgo' }], metrics: [{ name: 'activeUsers' }] }),
    minta('runRealtimeReport', { dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }], dimensionFilter: acara })]);
  const [r1, r2, r3, r4, r5] = B.reports.map(baris), julat = {}, cari = (l, f) => l.find(f) || {};
  for (const [n] of JULAT) julat[n] = {
    buka: cari(r1, q => q.dateRange == n && q.eventName == BUKA).eventCount || 0,
    mula: cari(r1, q => q.dateRange == n && q.eventName == MULA).eventCount || 0,
    unik: cari(r2, q => q.dateRange == n).totalUsers || 0,
    duit: cari(r4, q => q.dateRange == n).eventValue || 0 };
  const harian = {};
  for (const q of r3) (harian[q.date] ||= { buka: 0, mula: 0, duit: 0 })[q.eventName == BUKA ? 'buka' : 'mula'] = q.eventCount;
  for (const q of r5) (harian[q.date] ||= { buka: 0, mula: 0, duit: 0 }).duit = q.eventValue;
  const la = baris(a), le = baris(e), minit = Array(30).fill(0);
  for (const q of baris(m)) if (+q.minutesAgo < 30) minit[+q.minutesAgo] = q.activeUsers;
  return { masa: Date.now(), kini: { aktif5: cari(la, q => q.dateRange == 'm5').activeUsers || 0, aktif30: cari(la, q => q.dateRange == 'm30').activeUsers || 0, buka30: cari(le, q => q.eventName == BUKA).eventCount || 0, mula30: cari(le, q => q.eventName == MULA).eventCount || 0, minit }, julat, harian, zon: (B.reports[0].metadata || {}).timeZone || '' };
}

module.exports = async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  const { GA_PROPERTY_ID: id = '', GA_KUNCI_JSON: kj = '', STAT_KATA: kata = '' } = process.env;
  const kurang = [!/^\d+$/.test(id.trim()) && 'GA_PROPERTY_ID', !kj && 'GA_KUNCI_JSON', kata.length < 8 && 'STAT_KATA'].filter(Boolean);
  if (kurang.length) return res.status(503).json({ ralat: 'BELUM_SEDIA', kurang });
  const h = x => crypto.createHash('sha256').update(String(x)).digest();
  let beri = ''; try { beri = decodeURIComponent(req.headers['x-kata'] || '') } catch (e) {}
  if (!crypto.timingSafeEqual(h(beri), h(kata))) { await new Promise(r => setTimeout(r, 700)); return res.status(401).json({ ralat: 'KATA_SALAH' }) }
  let k; try { k = JSON.parse(kj); if (!k.client_email || !k.private_key) throw 0; k.private_key = k.private_key.replace(/\\n/g, '\n') } catch (e) { return res.status(503).json({ ralat: 'JSON_ROSAK' }) }
  try {
    if (!simpan || Date.now() - simpan.masa > 30000) simpan = await ambil(id.trim(), k);
    res.status(200).json(simpan);
  } catch (e) { console.error(e.message); res.status(502).json({ ralat: e.kod || 'GAGAL', emel: e.kod == 'TIADA_AKSES' ? k.client_email : undefined }) }
};
