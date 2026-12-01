import { fingerprint, limit, OPTIONS } from './beta.mjs';
const TIMEZONE = 'America/Los_Angeles';
const dateFormat = new Intl.DateTimeFormat('en-US', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
function dayKey(timestamp) {
  const parts = Object.fromEntries(dateFormat.formatToParts(new Date(timestamp)).map(p => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
const json = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' }});
async function matches(candidate, expected) {
  const encoder = new TextEncoder();
  const [left,right] = await Promise.all([candidate,expected].map(v=>crypto.subtle.digest('SHA-256',encoder.encode(v))));
  const a = new Uint8Array(left), b = new Uint8Array(right); let diff = 0;
  for(let i=0;i<a.length;i++) diff |= a[i]^b[i];
  return diff === 0;
}
export async function betaStats(request, env, now = Date.now()) {
  if(request.method !== 'GET') return new Response(null,{status:405,headers:{Allow:'GET','Cache-Control':'no-store'}});
  if(!env.BETA_DB || !env.BETA_DASHBOARD_TOKEN || env.BETA_DASHBOARD_TOKEN.length<24 || !env.BETA_RATE_LIMIT_SECRET) return json({error:'Dashboard is not configured.'},503);
  const origin = new URL(request.url).origin;
  if(request.headers.get('Sec-Fetch-Site')==='cross-site' || (request.headers.has('Origin') && request.headers.get('Origin')!==origin)) return json({error:'Access denied.'},403);
  try {
    const key = await fingerprint(`stats:${request.headers.get('CF-Connecting-IP') || 'unknown'}:${Math.floor(now/86400000)}`,env.BETA_RATE_LIMIT_SECRET);
    if(!await limit(env.BETA_DB,key,90,900000,now)) return json({error:'Too many requests. Try again in 15 minutes.'},429);
    const authorization=request.headers.get('Authorization') || '';
    const candidate=authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    if(!candidate || candidate.length>512 || !await matches(candidate,env.BETA_DASHBOARD_TOKEN)) return json({error:'Incorrect dashboard password.'},401);
    const db=env.BETA_DB;
    const statements=[
      db.prepare('SELECT COUNT(*) AS total, COALESCE(SUM(is_test),0) AS tests FROM beta_applications'),
      db.prepare('SELECT platform AS label, COUNT(*) AS count FROM beta_applications WHERE is_test=0 GROUP BY platform'),
      db.prepare('SELECT email_status AS label, COUNT(*) AS count FROM beta_applications WHERE is_test=0 GROUP BY email_status'),
      db.prepare('SELECT CAST(created_at / 3600000 AS INTEGER) AS hour, COUNT(*) AS count FROM beta_applications WHERE is_test=0 AND created_at>=? GROUP BY hour').bind(now-31*86400000),
      ...['status','player','format','library'].map(field=>db.prepare(`SELECT json_extract(answers,'$.${field}') AS label, COUNT(*) AS count FROM beta_applications WHERE is_test=0 GROUP BY label`)),
      db.prepare("SELECT j.value AS label, COUNT(*) AS count FROM beta_applications a, json_each(a.answers,'$.reasons') j WHERE a.is_test=0 GROUP BY j.value"),
    ];
    const result=await db.batch(statements);
    const counts=result[0].results[0];
    const daily=new Map(); const today=dayKey(now);
    const midnight=Date.parse(`${today}T12:00:00Z`);
    for(let i=29;i>=0;i--) daily.set(new Date(midnight-i*86400000).toISOString().slice(0,10),0);
    for(const row of result[3].results) { const day=dayKey(row.hour*3600000); if(daily.has(day)) daily.set(day,daily.get(day)+row.count); }
    // Only whitelisted survey choices leave the API. No applicant rows or free text.
    const group=(index, allowed)=>allowed.map(label=>({label,count:result[index].results.find(r=>r.label===label)?.count || 0}));
    return json({updatedAt:now,timeZone:TIMEZONE,total:counts.total-counts.tests,excludedTests:counts.tests,today:daily.get(today),daily:[...daily].map(([date,count])=>({date,count})),platforms:group(1,OPTIONS.platform),delivery:group(2,['sent','pending','sending','failed','exhausted']),surveys:{status:group(4,OPTIONS.status),player:group(5,OPTIONS.player),format:group(6,OPTIONS.format),library:group(7,OPTIONS.library),reasons:group(8,OPTIONS.reasons)}});
  } catch { return json({error:'Statistics are temporarily unavailable.'},503); }
}
