export const OPTIONS = {
  platform: ['macos', 'ios', 'both'],
  status: ['paid', 'free', 'new'],
  player: ['Audio Lounge', 'Apple Music', 'Audirvana', 'Roon', 'JRiver', 'foobar2000', 'VLC', 'Other'],
  format: ['FLAC', 'ALAC', 'DSD / SACD ISO', 'WAV / AIFF', 'AAC / MP3', 'Mixed / Other'],
  library: ['Under 1,000 tracks', '1,000–10,000 tracks', '10,001–50,000 tracks', 'Over 50,000 tracks', 'Still building my library'],
  reasons: ['Sound quality / Bit-perfect playback', 'DSD / USB DAC support', 'NAS / External storage', 'Library exploration', 'Remote control', 'Ambient display', 'AutoDJ', 'Ease of use'],
};
export const AGREEMENT = '2026-11-30-v1';
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
const clean = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max && !/[\u0000-\u001f\u007f]/.test(v) ? v.trim() : null;
export function validate(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const email = clean(data.email, 254)?.toLowerCase();
  if (!email || !/^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(email)) return null;
  const local = email.split('@')[0];
  if (local.length > 64 || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;
  for (const key of ['platform', 'status', 'player', 'format', 'library']) if (!OPTIONS[key].includes(data[key])) return null;
  if (!Array.isArray(data.reasons) || !data.reasons.length || data.reasons.length > 2 || new Set(data.reasons).size !== data.reasons.length || data.reasons.some(v => !OPTIONS.reasons.includes(v))) return null;
  const dac = clean(data.dac, 160), feedback = clean(typeof data.feedback === 'string' ? data.feedback.replace(/\r?\n/g, ' ') : data.feedback, 1000);
  const otherPlayer = data.player === 'Other' && data.otherPlayer ? clean(data.otherPlayer, 100) : '';
  if (!dac || !feedback || otherPlayer === null || data.agreed !== true || data.agreementVersion !== AGREEMENT || data.website) return null;
  return { email, platform: data.platform, answers: { status: data.status, player: data.player, otherPlayer, format: data.format, library: data.library, dac, reasons: data.reasons, feedback } };
}
export async function fingerprint(value, secret) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
export async function limit(db, key, max, ttl, now) {
  const row = await db.prepare(`INSERT INTO beta_rate_limits(key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires_at<=? THEN 1 ELSE count+1 END, expires_at=CASE WHEN expires_at<=? THEN excluded.expires_at ELSE expires_at END RETURNING count`).bind(key, now + ttl, now, now).first();
  return row.count <= max;
}
function links(env, platform) {
  return (platform === 'both' ? [['macOS', env.TESTFLIGHT_MAC_URL], ['iOS & iPadOS', env.TESTFLIGHT_IOS_URL]] : [[platform === 'macos' ? 'macOS' : 'iOS & iPadOS', platform === 'macos' ? env.TESTFLIGHT_MAC_URL : env.TESTFLIGHT_IOS_URL]]).map(([name, value]) => {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'testflight.apple.com' || !/^\/join\/[A-Za-z0-9]+$/.test(url.pathname) || url.search || url.hash) throw new Error('configuration');
    return [name, url.href];
  });
}
export function invitation(env, platform) {
  const selected = links(env, platform);
  const paragraphs = [
    'Thank you for sharing feedback for a future Audio Lounge 2.1 release. Development has not started and a 2.1 beta is not yet available. The invitation below is for our existing Apple TestFlight program and currently available builds.',
    'Beta testing is completely free. In the TestFlight build, use the in-app full-version unlock to enable full playback at no cost. All TestFlight in-app purchases are for testing purposes only. You will not be charged.',
    'TestFlight purchases are separate from official App Store purchases and do not carry over to the official release. Existing App Store purchases remain valid.',
    'Beta software may contain bugs or unexpected playback issues. Please actively test the features you care about and send feedback, reproduction steps, and your device / DAC details to support@audiolounge.app.',
    'Your application is used only for beta testing, related communication, and product improvement. You have not been subscribed to marketing emails.',
  ];
  return { from: 'Audio Lounge Beta Program <beta@audiolounge.app>', reply_to: 'support@audiolounge.app', subject: 'Your Audio Lounge Beta Invitation', text: ['Audio Lounge Beta Program', paragraphs[0], ...selected.map(([name, url]) => `${name}: ${url}`), ...paragraphs.slice(1)].join('\n\n'), html: `<div style="background:#f5f5f7;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,Arial,sans-serif;color:#1d1d1f"><div style="max-width:580px;margin:auto;background:#fff;border-radius:24px;padding:32px"><p style="color:#0071e3;font-weight:600">Audio Lounge Beta Program</p><h1 style="font-size:28px">Your Audio Lounge Beta Invitation</h1><p>${paragraphs[0]}</p>${selected.map(([name, url]) => `<p><a style="color:#0071e3;font-weight:600" href="${url}">Join the ${name.replace('&', '&amp;')} beta</a></p>`).join('')}${paragraphs.slice(1).map(p => `<p style="line-height:1.6">${p}</p>`).join('')}<a href="mailto:support@audiolounge.app" style="color:#0071e3">Send feedback</a></div></div>` };
}
// Stable idempotency key prevents double delivery after a timeout or Worker crash.
// All retries stop within Resend's 24-hour idempotency retention window.
export async function sendInvitation(env, id, fetcher = fetch, now = Date.now()) {
  const row = await env.BETA_DB.prepare(`UPDATE beta_applications SET email_status='sending',lease_until=?,email_attempts=email_attempts+1 WHERE id=? AND email_status!='sent' AND email_status!='exhausted' AND email_attempts<6 AND created_at>? AND next_attempt_at<=? AND lease_until<=? RETURNING *`).bind(now + 60000, id, now - 23 * 3600000, now, now).first();
  if (!row) return false;
  try {
    const response = await fetcher('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `beta-v1-${row.id}` }, body: JSON.stringify({ ...invitation(env, row.platform), to: [row.email] }), signal: AbortSignal.timeout(15000) });
    const result = await response.json();
    if (!response.ok || typeof result.id !== 'string' || !result.id) throw new Error('provider');
    await env.BETA_DB.prepare(`UPDATE beta_applications SET email_status='sent',sent_at=?,resend_id=?,lease_until=0,last_error=NULL WHERE id=?`).bind(now, result.id, id).run();
    return true;
  } catch {
    await env.BETA_DB.prepare(`UPDATE beta_applications SET email_status='failed',last_error='delivery_unconfirmed',lease_until=0,next_attempt_at=? WHERE id=?`).bind(now + Math.min(3600000, 60000 * 2 ** row.email_attempts), id).run();
    return false;
  }
}
export async function retryInvitations(env, now = Date.now()) {
  if (!env.BETA_DB || !env.RESEND_API_KEY) return;
  await env.BETA_DB.prepare(`DELETE FROM beta_rate_limits WHERE expires_at<=?`).bind(now).run();
  await env.BETA_DB.prepare(`UPDATE beta_applications SET email_status='exhausted',lease_until=0 WHERE email_status!='sent' AND (email_attempts>=6 OR created_at<=?) AND lease_until<=?`).bind(now - 23 * 3600000, now).run();
  const rows = await env.BETA_DB.prepare(`SELECT id FROM beta_applications WHERE email_status IN ('pending','failed','sending') AND next_attempt_at<=? AND lease_until<=? AND email_attempts<6 AND created_at>? LIMIT 20`).bind(now, now, now - 23 * 3600000).all();
  for (const row of rows.results) await sendInvitation(env, row.id, fetch, now);
}
export async function betaAPI(request, env, fetcher = fetch) {
  const url = new URL(request.url);
  if (url.pathname === '/api/beta/config' && request.method === 'GET') return env.TURNSTILE_SITE_KEY ? json({ siteKey: env.TURNSTILE_SITE_KEY, agreementVersion: AGREEMENT, options: OPTIONS }) : json({ error: 'Applications are temporarily unavailable. Please try again later.' }, 503);
  if (url.pathname !== '/api/beta/apply') return json({ error: 'Not found.' }, 404);
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  if (request.headers.get('Origin') !== url.origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') return json({ error: 'Please submit from our website.' }, 403);
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) return json({ error: 'Expected JSON.' }, 415);
  if (!env.BETA_DB || !env.RESEND_API_KEY || !env.TURNSTILE_SECRET_KEY || !env.BETA_RATE_LIMIT_SECRET) return json({ error: 'Applications are temporarily unavailable. Please try again later.' }, 503);
  try {
    // Stream with a hard size cap, including requests without Content-Length.
    const reader = request.body?.getReader();
    if (!reader) return json({ error: 'Application required.' }, 400);
    let size = 0, chunks = [];
    while (true) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > 12000) { await reader.cancel(); return json({ error: 'Application too large.' }, 413); } chunks.push(value); }
    const bytes = new Uint8Array(size); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    let data; try { data = JSON.parse(new TextDecoder().decode(bytes)); } catch { return json({ error: 'Invalid JSON.' }, 400); }
    const application = validate(data);
    if (!application || typeof data.turnstileToken !== 'string' || !data.turnstileToken || data.turnstileToken.length > 2048) return json({ error: 'Complete all required fields, choose up to two reasons, and accept the agreement.' }, 400);
    // Validate server-only links before accepting an application.
    links(env, application.platform);
    const now = Date.now();
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const ipKey = await fingerprint(`ip:${ip}:${Math.floor(now / 86400000)}`, env.BETA_RATE_LIMIT_SECRET);
    if (!await limit(env.BETA_DB, ipKey, 10, 3600000, now)) return json({ error: 'Too many attempts. Please try again in an hour.' }, 429);
    const verification = await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: data.turnstileToken }), signal: AbortSignal.timeout(10000) });
    const challenge = await verification.json();
    if (!verification.ok || challenge.success !== true || challenge.hostname !== url.hostname || challenge.action !== 'beta-apply') return json({ error: 'Please complete the security check again.' }, 400);
    const tokenKey = await fingerprint(`token:${data.turnstileToken}`, env.BETA_RATE_LIMIT_SECRET);
    if (!await limit(env.BETA_DB, tokenKey, 1, 600000, now)) return json({ error: 'Please complete a new security check.' }, 400);
    const emailKey = await fingerprint(`email:${application.email}`, env.BETA_RATE_LIMIT_SECRET);
    if (!await limit(env.BETA_DB, emailKey, 3, 86400000, now)) return json({ error: 'Too many attempts for this address. Please try again tomorrow or contact support@audiolounge.app.' }, 429);
    const id = crypto.randomUUID();
    await env.BETA_DB.prepare(`INSERT INTO beta_applications(id,email,created_at,platform,answers,agreement_version,agreed) VALUES (?,?,?,?,?,?,1) ON CONFLICT(email) DO NOTHING`).bind(id, application.email, now, application.platform, JSON.stringify(application.answers), AGREEMENT).run();
    const row = await env.BETA_DB.prepare('SELECT id,email_status FROM beta_applications WHERE email=?').bind(application.email).first();
    const duplicate = row.id !== id;
    if (row.email_status === 'sent') return json({ status: 'already_sent', duplicate });
    const sent = await sendInvitation(env, row.id, fetcher, now);
    return json({ status: sent ? 'sent' : 'pending', duplicate }, sent ? 200 : 202);
  } catch {
    // Do not log email addresses, answers, tokens, links, or provider responses.
    return json({ error: 'We could not confirm your submission. Please try again shortly. If you already submitted, your application is preserved.' }, 503);
  }
}
