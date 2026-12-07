import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { betaAPI, validate, invitation, sendInvitation, retryInvitations, AGREEMENT } from '../src/beta.mjs';
import worker from '../src/worker.mjs';
import { betaStats } from '../src/beta-stats.mjs';
import { runBetaDigest, collectDigest, digestEmail } from '../src/beta-digest.mjs';
class D1 {
  constructor() { this.db = new DatabaseSync(':memory:'); this.db.exec(readFileSync(new URL('../migrations/0001_beta.sql', import.meta.url), 'utf8')); this.db.exec(readFileSync(new URL('../migrations/0002_beta_stats.sql', import.meta.url), 'utf8')); this.db.exec(readFileSync(new URL('../migrations/0003_beta_digest.sql', import.meta.url), 'utf8')); }
  async batch(statements) { return Promise.all(statements.map(s=>s.all())); }
  prepare(sql) { const statement = this.db.prepare(sql); let args = []; return { bind(...values) { args = values; return this; }, async first() { return statement.get(...args) || null; }, async run() { return statement.run(...args); }, async all() { return { results: statement.all(...args) }; } }; }
}
const valid = () => ({ email: 'Listener@example.com', platform: 'macos', status: 'paid', player: 'Roon', format: 'FLAC', library: '1,000–10,000 tracks', dac: 'Built-in Audio', reasons: ['Remote control'], feedback: 'Test remote playback.', agreed: true, agreementVersion: AGREEMENT, turnstileToken: crypto.randomUUID() });
const envFor = () => ({ BETA_DB: new D1(), RESEND_API_KEY: 'test-server-secret', TURNSTILE_SECRET_KEY: 'test-turnstile-secret', TURNSTILE_SITE_KEY: 'public-site-key', BETA_RATE_LIMIT_SECRET: 'test-rate-secret', TESTFLIGHT_MAC_URL: 'https://testflight.apple.com/join/TestMac1', TESTFLIGHT_IOS_URL: 'https://testflight.apple.com/join/TestIOS1' });
function request(data = valid(), options = {}) { return new Request('https://audiolounge.app/api/beta/apply', { method: 'POST', headers: { Origin: 'https://audiolounge.app', 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.1', ...options.headers }, body: typeof data === 'string' ? data : JSON.stringify(data) }); }
function provider({ fail = false, challenge = {} } = {}) { const sent = []; const fn = async (url, init) => { if (url.includes('siteverify')) return Response.json({ success: true, hostname: 'audiolounge.app', action: 'beta-apply', ...challenge }); sent.push({ ...JSON.parse(init.body), key: init.headers['Idempotency-Key'] }); return fail ? Response.json({ error: 'failed' }, { status: 500 }) : Response.json({ id: 'email-123' }); }; return { sent, fn }; }
test('required fields, strict enums, length, consent and at most two distinct reasons', () => {
  assert.ok(validate(valid()));
  for (const key of ['email','platform','status','player','format','library','dac','reasons','feedback','agreed','agreementVersion']) { const data = valid(); delete data[key]; assert.equal(validate(data), null, key); }
  for (const patch of [{ platform:'invalid' }, { email:'bad@' }, { dac:' ' }, { feedback:'x'.repeat(1001) }, { agreed:'true' }, { reasons:[] }, { reasons:['Remote control','AutoDJ','Ambient display'] }, { reasons:['AutoDJ','AutoDJ'] }, { reasons:['invalid'] }, { website:'bot' }]) assert.equal(validate({ ...valid(), ...patch }), null);
  assert.ok(validate({ ...valid(), reasons:['Remote control','AutoDJ'], player:'Other', otherPlayer:'My player' }));
});
for (const platform of ['macos','ios','both']) test(`${platform} invitation, database persistence and no public links`, async () => {
  const env = envFor(), mail = provider();
  const response = await betaAPI(request({ ...valid(), platform }), env, mail.fn);
  assert.equal(response.status, 200); const body = await response.text(); assert.equal(JSON.parse(body).status, 'sent'); assert.doesNotMatch(body, /testflight|secret/i);
  assert.equal(mail.sent.length, 1); const item = mail.sent[0];
  assert.equal(item.from, 'Audio Lounge Beta Program <beta@audiolounge.app>'); assert.equal(item.reply_to,'support@audiolounge.app'); assert.equal(item.subject,'Your Audio Lounge 2.1 Beta Invitation');
  assert.equal(item.text.includes(env.TESTFLIGHT_MAC_URL), platform !== 'ios'); assert.equal(item.text.includes(env.TESTFLIGHT_IOS_URL), platform !== 'macos');
  assert.match(item.text, /You will not be charged/); assert.match(item.html, /Existing App Store purchases remain valid/);
  const row = await env.BETA_DB.prepare('SELECT * FROM beta_applications').first(); assert.equal(row.email,'listener@example.com'); assert.equal(row.platform,platform); assert.equal(row.email_status,'sent'); assert.equal(row.agreed,1); assert.equal(row.agreement_version,AGREEMENT); assert.equal(JSON.parse(row.answers).dac,'Built-in Audio'); assert.ok(row.created_at); assert.ok(row.sent_at);
});
test('duplicate and concurrent submissions keep original answers and send once', async () => {
  const env = envFor(), mail = provider();
  const results = await Promise.all([betaAPI(request(),env,mail.fn),betaAPI(request({ ...valid(), platform:'both' }),env,mail.fn)]);
  assert.ok(results.every(r => [200,202].includes(r.status))); assert.equal(mail.sent.length,1);
  const again = await betaAPI(request(),env,mail.fn); assert.equal((await again.json()).status,'already_sent');
  assert.equal(mail.sent.length,1); assert.equal((await env.BETA_DB.prepare('SELECT count(*) AS n FROM beta_applications').first()).n,1);
});
test('failed email persists, cooldown blocks resends, retry uses same idempotency key', async () => {
  const env = envFor(), bad = provider({ fail:true });
  const response = await betaAPI(request(), env, bad.fn); assert.equal(response.status,202); assert.equal((await response.json()).status,'pending');
  const row = await env.BETA_DB.prepare('SELECT * FROM beta_applications').first(); assert.equal(row.email_status,'failed'); assert.equal(row.last_error,'delivery_unconfirmed');
  const good = provider(); assert.equal(await sendInvitation(env,row.id,good.fn),false); assert.equal(good.sent.length,0);
  assert.equal(await sendInvitation(env,row.id,good.fn,row.next_attempt_at+1),true); assert.equal(good.sent[0].key,bad.sent[0].key);
  assert.equal(await sendInvitation(env,row.id,good.fn,row.next_attempt_at+2),false);
});
test('ambiguous provider timeout preserves record and retries safely', async () => {
  const env = envFor(), mail = provider();
  const timeout = async (url, init) => url.includes('siteverify') ? mail.fn(url,init) : Promise.reject(new Error('timeout'));
  assert.equal((await betaAPI(request(),env,timeout)).status,202);
  const row = await env.BETA_DB.prepare('SELECT * FROM beta_applications').first(); assert.equal(row.email_status,'failed');
  assert.equal(await sendInvitation(env,row.id,mail.fn,row.next_attempt_at+1),true);
});
test('crashed sending lease recovers; exhausted and old invitations are never resent', async () => {
  const env = envFor(), mail = provider({fail:true}); await betaAPI(request(),env,mail.fn);
  const row = await env.BETA_DB.prepare('SELECT * FROM beta_applications').first(); const now = row.next_attempt_at+1;
  await env.BETA_DB.prepare("UPDATE beta_applications SET email_status='sending',lease_until=?").bind(now+60000).run();
  assert.equal(await sendInvitation(env,row.id,provider().fn,now),false);
  assert.equal(await sendInvitation(env,row.id,provider().fn,now+60001),true);
  await env.BETA_DB.prepare("UPDATE beta_applications SET email_status='failed',email_attempts=6,lease_until=0").run(); await retryInvitations(env,now+60002);
  assert.equal((await env.BETA_DB.prepare('SELECT email_status FROM beta_applications').first()).email_status,'exhausted');
  await env.BETA_DB.prepare("UPDATE beta_applications SET email_status='failed',email_attempts=1,created_at=?").bind(now-24*3600000).run();
  assert.equal(await sendInvitation(env,row.id,provider().fn,now),false);
});
test('Turnstile rejects failure, hostname mismatch and action mismatch without persistence', async () => {
  for (const challenge of [{success:false},{hostname:'evil.example'},{action:'other'}]) { const env = envFor(), mail = provider({challenge}); assert.equal((await betaAPI(request(),env,mail.fn)).status,400); assert.equal(mail.sent.length,0); assert.equal((await env.BETA_DB.prepare('SELECT count(*) AS n FROM beta_applications').first()).n,0); }
});
test('origin, method, content type, malformed and oversized body protection', async () => {
  const env = envFor(), mail = provider();
  assert.equal((await betaAPI(request(valid(),{headers:{Origin:'https://evil.example'}}),env,mail.fn)).status,403);
  assert.equal((await betaAPI(new Request('https://audiolounge.app/api/beta/apply'),env,mail.fn)).status,405);
  assert.equal((await betaAPI(request(valid(),{headers:{'Content-Type':'text/plain'}}),env,mail.fn)).status,415);
  assert.equal((await betaAPI(request('{'),env,mail.fn)).status,400);
  assert.equal((await betaAPI(request('x'.repeat(12001)),env,mail.fn)).status,413); assert.equal(mail.sent.length,0);
});
test('IP and email rate limiting use HMAC, never raw personal identifiers', async () => {
  const env = envFor(), mail = provider();
  for (let i=0;i<10;i++) await betaAPI(request({...valid(),email:`test${i}@example.com`}),env,mail.fn);
  assert.equal((await betaAPI(request({...valid(),email:'last@example.com'}),env,mail.fn)).status,429);
  const keys = (await env.BETA_DB.prepare('SELECT key FROM beta_rate_limits').all()).results; assert.ok(keys.every(row => /^[a-f0-9]{64}$/.test(row.key)));
  const env2 = envFor(); for(let i=0;i<3;i++) await betaAPI(request(),env2,mail.fn);
  assert.equal((await betaAPI(request(),env2,mail.fn)).status,429);
});
test('config exposes public site key and choices only; missing config fails closed', async () => {
  const env = envFor(); const response = await betaAPI(new Request('https://audiolounge.app/api/beta/config'),env); const text = await response.text(); assert.match(text,/public-site-key/); assert.doesNotMatch(text,/secret|TestMac|TestIOS|RESEND/);
  delete env.BETA_DB; assert.equal((await betaAPI(request(),env,provider().fn)).status,503);
});
test('existing static assets and HALO analytics preserve behavior', async () => {
  const points = []; const env = { ASSETS:{fetch:async () => new Response('asset')}, HALO_DOWNLOADS:{writeDataPoint:p=>points.push(p)} };
  assert.equal(await (await worker.fetch(new Request('https://audiolounge.app/'),env)).text(),'asset');
  await worker.fetch(new Request('https://audiolounge.app/halo/releases/v1/halo-daemon-linux-arm64'),env); assert.equal(points.length,1);
  await worker.fetch(new Request('https://audiolounge.app/halo/releases/v1/halo-daemon-linux-arm64',{headers:{range:'bytes=0-10'}}),env); assert.equal(points.length,1);
});
test('existing home metadata and purchase links preserved, client has no invitation links', () => {
  const home = readFileSync(new URL('../index.html',import.meta.url),'utf8'); assert.match(home,/href="https:\/\/audiolounge.app\/"/); assert.match(home,/id6767935421/); assert.match(home,/id6797962758/); assert.match(home,/href="\/beta\/"/); assert.doesNotMatch(home,/2\.0 — Sneak Peek/); assert.match(home,/Audio Lounge 2\.1 — Beta Testers Wanted/);
  for (const path of ['../beta/index.html','../js/beta.js']) assert.doesNotMatch(readFileSync(new URL(path,import.meta.url),'utf8'),/testflight\.apple\.com|RESEND_API_KEY|TESTFLIGHT_MAC_URL|TURNSTILE_SECRET_KEY/);
});

test('Turnstile token cannot send to multiple addresses even if provider revalidates it', async () => {
  const env = envFor(), mail = provider(); const data = valid();
  assert.equal((await betaAPI(request(data),env,mail.fn)).status,200);
  assert.equal((await betaAPI(request({...data,email:'second@example.com'}),env,mail.fn)).status,400);
  assert.equal(mail.sent.length,1);
});

const dashboardToken='test-dashboard-password-at-least-24-characters';
const statsRequest=(token=dashboardToken,headers={})=>new Request('https://audiolounge.app/api/beta/stats',{headers:{Authorization:`Bearer ${token}`,'CF-Connecting-IP':'192.0.2.55',...headers}});
test('dashboard fails closed without configuration or correct authentication',async()=>{
  const env=envFor(); assert.equal((await betaStats(statsRequest(),env)).status,503); env.BETA_DASHBOARD_TOKEN=dashboardToken;
  for(const token of ['', 'wrong', 'x'.repeat(513)]){const response=await betaStats(statsRequest(token),env);assert.equal(response.status,401);assert.doesNotMatch(await response.text(),/platform|email_status|total/);}
  assert.equal((await betaStats(statsRequest(dashboardToken,{Origin:'https://evil.example'}),env)).status,403);
  assert.equal((await betaStats(new Request('https://audiolounge.app/api/beta/stats',{method:'POST'}),env)).status,405);
});
test('dashboard aggregates actual survey data, excludes tests, and never returns personal or free-text answers',async()=>{
  const env=envFor();env.BETA_DASHBOARD_TOKEN=dashboardToken;
  const now=Date.parse('2026-12-01T02:00:00Z');
  const insert=async(id,platform,created,status,answers,isTest=0)=>env.BETA_DB.prepare('INSERT INTO beta_applications(id,email,created_at,platform,answers,agreement_version,agreed,email_status,is_test) VALUES(?,?,?,?,?,?,1,?,?)').bind(id,`${id}@private.example`,created,platform,JSON.stringify(answers),AGREEMENT,status,isTest).run();
  await insert('one','macos',now,'sent',{...valid(),dac:'PRIVATE DAC MODEL',feedback:'PRIVATE FEEDBACK',reasons:['AutoDJ','Remote control']});
  await insert('two','both',now-86400000,'failed',{...valid(),status:'free',player:'Other',otherPlayer:'PRIVATE PLAYER',reasons:['AutoDJ']});
  await insert('test','ios',now,'sent',valid(),1);
  const response=await betaStats(statsRequest(),env,now);assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'no-store');assert.match(response.headers.get('X-Robots-Tag'),/noindex/);
  const text=await response.text();assert.doesNotMatch(text,/private|PRIVATE|@|agreement_version|resend_id|feedback|otherPlayer|dac/);
  const data=JSON.parse(text);assert.equal(data.total,2);assert.equal(data.excludedTests,1);assert.equal(data.today,1);assert.equal(data.timeZone,'America/Los_Angeles');assert.equal(data.daily.length,30);assert.equal(data.daily.at(-1).date,'2026-11-30');
  assert.equal(data.platforms.find(r=>r.label==='ios').count,0);assert.equal(data.surveys.reasons.find(r=>r.label==='AutoDJ').count,2);assert.equal(data.surveys.reasons.find(r=>r.label==='Remote control').count,1);assert.equal(data.delivery.find(r=>r.label==='failed').count,1);
});
test('dashboard handles empty data and enforces request rate limit',async()=>{
  const env=envFor();env.BETA_DASHBOARD_TOKEN=dashboardToken;
  const empty=await betaStats(statsRequest(),env);const data=await empty.json();assert.equal(data.total,0);assert.equal(data.today,0);assert.ok(data.daily.every(r=>r.count===0));
  for(let i=1;i<90;i++)assert.equal((await betaStats(statsRequest('wrong'),env)).status,401);
  assert.equal((await betaStats(statsRequest(),env)).status,429);
});
test('dashboard Pacific daily bucketing handles daylight saving transition',async()=>{
  const env=envFor();env.BETA_DASHBOARD_TOKEN=dashboardToken;
  for(const [id,created] of [['before','2026-11-01T07:30:00Z'],['after','2026-11-01T09:30:00Z']]) await env.BETA_DB.prepare('INSERT INTO beta_applications(id,email,created_at,platform,answers,agreement_version,agreed) VALUES(?,?,?,?,?,?,1)').bind(id,`${id}@example.com`,Date.parse(created),'macos',JSON.stringify(valid()),AGREEMENT).run();
  const data=await (await betaStats(statsRequest(),env,Date.parse('2026-11-02T07:30:00Z'))).json();assert.equal(data.today,2);assert.equal(data.daily.at(-1).date,'2026-11-01');
});
test('dashboard migration marks existing deployment smoke test without deleting applications',()=>{
  const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../migrations/0001_beta.sql',import.meta.url),'utf8'));
  const feedback='Deployment smoke test: verify the application, D1 persistence, and both-platform invitation email. Survey values are test data.';
  db.prepare("INSERT INTO beta_applications(id,email,created_at,platform,answers,agreement_version,agreed) VALUES('test','test@example.com',0,'both',?,'v1',1)").run(JSON.stringify({feedback}));
  db.exec(readFileSync(new URL('../migrations/0002_beta_stats.sql',import.meta.url),'utf8'));assert.equal(db.prepare('SELECT is_test FROM beta_applications').get().is_test,1);assert.equal(db.prepare('SELECT count(*) AS n FROM beta_applications').get().n,1);
});

const digestNow=Date.parse('2026-12-01T03:00:00Z');
async function digestEnv(){const env=envFor();await env.BETA_DB.prepare('UPDATE beta_digest_state SET next_due_at=?').bind(digestNow).run();return env;}
async function seedDigest(env,id='real',patch={}){const record={created:digestNow-1000,platform:'both',status:'sent',test:0,...patch};await env.BETA_DB.prepare('INSERT INTO beta_applications(id,email,created_at,platform,answers,agreement_version,agreed,email_status,is_test) VALUES(?,?,?,?,?,?,1,?,?)').bind(id,`${id}@private.example`,record.created,record.platform,JSON.stringify({...valid(),dac:'PRIVATE DAC',feedback:'PRIVATE FEEDBACK',otherPlayer:'PRIVATE PLAYER'}),AGREEMENT,record.status,record.test).run();}
test('summary respects 48-hour deadline and skips empty periods and test-only applicants',async()=>{
  const env=await digestEnv(),mail=provider();await seedDigest(env,'test',{test:1});
  assert.equal(await runBetaDigest(env,digestNow-1,mail.fn),'not_due');assert.equal(await runBetaDigest(env,digestNow,mail.fn),'skipped');assert.equal(mail.sent.length,0);
  const state=await env.BETA_DB.prepare('SELECT * FROM beta_digest_state').first();assert.equal(state.next_due_at,digestNow+48*3600000);assert.equal(state.last_period_end,digestNow);
});
test('summary aggregates new and total platforms, delivery and interests without personal data',async()=>{
  const env=await digestEnv(),mail=provider();await seedDigest(env);await seedDigest(env,'old',{platform:'macos',created:digestNow-5*86400000});await seedDigest(env,'test',{test:1});
  await env.BETA_DB.prepare('UPDATE beta_digest_state SET last_period_end=?').bind(digestNow-2*86400000).run();
  assert.equal(await runBetaDigest(env,digestNow,mail.fn),'sent');assert.equal(mail.sent.length,1);const payload=mail.sent[0];assert.deepEqual(payload.to,['support@audiolounge.app']);assert.equal(payload.from,'Audio Lounge Beta Program <beta@audiolounge.app>');assert.equal(payload.reply_to,'support@audiolounge.app');assert.match(payload.text,/New applications: 1/);assert.match(payload.text,/Total applications: 2/);assert.match(payload.text,/Both: 1 \/ 1/);assert.match(payload.text,/Remote control: 1/);assert.doesNotMatch(JSON.stringify(payload),/private\.example|PRIVATE|TestMac|TestIOS|RESEND_API_KEY/);
  const report=await env.BETA_DB.prepare('SELECT * FROM beta_digest_reports').first();assert.equal(report.status,'sent');assert.equal(report.attempts,1);assert.ok(report.resend_id);assert.equal(await runBetaDigest(env,digestNow+1000,mail.fn),'not_due');
});
test('summary failures preserve a frozen payload and retry with the same idempotency key',async()=>{
  const env=await digestEnv(),bad=provider({fail:true});await seedDigest(env);assert.equal(await runBetaDigest(env,digestNow,bad.fn),'failed');
  const row=await env.BETA_DB.prepare('SELECT * FROM beta_digest_reports').first();assert.equal(row.status,'failed');const good=provider();
  assert.equal(await runBetaDigest(env,digestNow+1,good.fn),'cooldown');await seedDigest(env,'arrived-later',{created:digestNow+1000});
  assert.equal(await runBetaDigest(env,row.next_attempt_at+1,good.fn),'sent');assert.equal(good.sent[0].key,bad.sent[0].key);assert.equal(JSON.stringify(good.sent[0]),JSON.stringify({...bad.sent[0]}));
  const state=await env.BETA_DB.prepare('SELECT * FROM beta_digest_state').first();assert.equal(state.last_period_end,digestNow);assert.equal(state.next_due_at,digestNow+48*3600000);
  const next=await collectDigest(env.BETA_DB,state.last_period_end,state.next_due_at);assert.equal(next.newCount,1);
});
test('summary continues reporting unresolved issues even when there are no new registrations',async()=>{
  for(const status of ['failed','exhausted','pending','sending']){const env=await digestEnv(),mail=provider();await seedDigest(env,'issue',{status,created:digestNow-3*86400000});await env.BETA_DB.prepare('UPDATE beta_digest_state SET last_period_end=?').bind(digestNow-2*86400000).run();assert.equal(await runBetaDigest(env,digestNow,mail.fn),'sent');assert.match(mail.sent[0].text,/New applications: 0/);assert.match(mail.sent[0].text,/Delivery issues requiring attention: 1/);}
});
test('summary leases prevent concurrent duplicate sends and recover from a stale lease',async()=>{
  const env=await digestEnv(),mail=provider();await seedDigest(env);
  await env.BETA_DB.prepare('UPDATE beta_digest_state SET lease_until=?').bind(digestNow+60000).run();assert.equal(await runBetaDigest(env,digestNow,mail.fn),'not_due');
  const results=await Promise.all([runBetaDigest(env,digestNow+60001,mail.fn),runBetaDigest(env,digestNow+60001,mail.fn)]);assert.ok(results.includes('sent'));assert.equal(mail.sent.length,1);
});
test('summary stops retries before idempotency expiration and preserves unreported signups',async()=>{
  for(const attempts of [1,6]){const env=await digestEnv(),bad=provider({fail:true});await seedDigest(env);await runBetaDigest(env,digestNow,bad.fn);await env.BETA_DB.prepare('UPDATE beta_digest_reports SET attempts=?').bind(attempts).run();const good=provider();const now=attempts===6?digestNow+1000:digestNow+23*3600000;assert.equal(await runBetaDigest(env,now,good.fn),'exhausted');assert.equal(good.sent.length,0);const state=await env.BETA_DB.prepare('SELECT * FROM beta_digest_state').first();assert.equal(state.last_period_end,0);assert.equal(state.active_report_id,null);assert.equal((await env.BETA_DB.prepare('SELECT status FROM beta_digest_reports').first()).status,'exhausted');}
});
test('summary uses the same suppression and retry rules for provider timeouts',async()=>{
  const env=await digestEnv();await seedDigest(env);assert.equal(await runBetaDigest(env,digestNow,async()=>{throw new Error('timeout');}),'failed');const row=await env.BETA_DB.prepare('SELECT * FROM beta_digest_reports').first();assert.equal(row.status,'failed');assert.equal(row.last_error,'delivery_unconfirmed');assert.equal(await runBetaDigest(env,row.next_attempt_at+1,provider().fn),'sent');
});
