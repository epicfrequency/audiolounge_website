import { OPTIONS } from './beta.mjs';
const INTERVAL = 48*3600000;
const RETRY_WINDOW = 23*3600000;
const TIMEZONE = 'America/Los_Angeles';
const escapeHTML = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date = timestamp => new Intl.DateTimeFormat('en-US',{timeZone:TIMEZONE,dateStyle:'medium',timeStyle:'short'}).format(new Date(timestamp));
export async function collectDigest(db,start,end) {
  const result=await db.batch([
    db.prepare('SELECT COUNT(*) AS total,COALESCE(SUM(created_at>? AND created_at<=?),0) AS new_count FROM beta_applications WHERE is_test=0 AND created_at<=?').bind(start,end,end),
    db.prepare('SELECT platform,COUNT(*) AS total,COALESCE(SUM(created_at>? AND created_at<=?),0) AS new_count FROM beta_applications WHERE is_test=0 AND created_at<=? GROUP BY platform').bind(start,end,end),
    db.prepare('SELECT email_status,COUNT(*) AS count FROM beta_applications WHERE is_test=0 AND created_at<=? GROUP BY email_status').bind(end),
    db.prepare("SELECT COUNT(*) AS count FROM beta_applications WHERE is_test=0 AND created_at<=? AND (email_status IN ('failed','exhausted') OR (email_status IN ('pending','sending') AND created_at<=?))").bind(end,end-15*60000),
    db.prepare("SELECT j.value AS label,COUNT(*) AS count FROM beta_applications a,json_each(a.answers,'$.reasons') j WHERE a.is_test=0 AND a.created_at>? AND a.created_at<=? GROUP BY j.value ORDER BY count DESC,j.value LIMIT 8").bind(start,end),
  ]);
  const group=Object.fromEntries(result[2].results.map(r=>[r.email_status,r.count]));
  return {start,end,total:result[0].results[0].total,newCount:result[0].results[0].new_count,issues:result[3].results[0].count,platforms:OPTIONS.platform.map(platform=>({platform,total:result[1].results.find(r=>r.platform===platform)?.total||0,newCount:result[1].results.find(r=>r.platform===platform)?.new_count||0})),delivery:{sent:group.sent||0,pending:(group.pending||0)+(group.sending||0),retrying:group.failed||0,stopped:group.exhausted||0},reasons:result[4].results.filter(r=>OPTIONS.reasons.includes(r.label))};
}
export function digestEmail(data) {
  const names={macos:'macOS',ios:'iOS & iPadOS',both:'Both'};
  const period=`${data.start ? date(data.start) : 'Program launch'} to ${date(data.end)} (Pacific time)`;
  const lines=[`Audio Lounge Beta Summary`,period,`New applications: ${data.newCount}`,`Total applications: ${data.total}`,`Invitations accepted by Resend: ${data.delivery.sent}`,`Pending / sending: ${data.delivery.pending}`,`Waiting to retry: ${data.delivery.retrying}`,`Retry stopped: ${data.delivery.stopped}`,`Delivery issues requiring attention: ${data.issues}`,'Platform distribution (new / total):',...data.platforms.map(p=>`${names[p.platform]}: ${p.newCount} / ${p.total}`),'Most selected reasons / test interests (new applicants):',...(data.reasons.length?data.reasons.map(r=>`${r.label}: ${r.count}`):['No new survey selections.']),'Dashboard: https://audiolounge.app/beta/stats/','Deployment test applications are excluded. Applicants may choose up to two reasons. Counts reflect this report snapshot; provider acceptance does not confirm inbox delivery.'];
  return {from:'Audio Lounge Beta Program <beta@audiolounge.app>',reply_to:'support@audiolounge.app',to:['support@audiolounge.app'],subject:'Audio Lounge Beta Program — 2-Day Summary',text:lines.join('\n\n'),html:`<div style="background:#f5f5f7;padding:32px 16px;color:#1d1d1f;font-family:-apple-system,BlinkMacSystemFont,Arial,sans-serif"><div style="max-width:600px;margin:auto;background:#fff;padding:32px;border-radius:24px"><p style="color:#0071e3;font-weight:600">Audio Lounge Beta Program</p><h1 style="font-size:28px">Your 2-day beta summary</h1><p style="color:#6e6e73">${escapeHTML(period)}</p><h2 style="font-size:22px">${data.newCount} new · ${data.total} total applications</h2><p>Invitations accepted: <strong>${data.delivery.sent}</strong><br>Pending / sending: ${data.delivery.pending}<br>Waiting to retry: ${data.delivery.retrying}<br>Retry stopped: ${data.delivery.stopped}<br>Delivery issues: <strong>${data.issues}</strong></p><h2 style="font-size:20px">Platforms</h2><table style="width:100%;text-align:left"><tr><th>Platform</th><th>New</th><th>Total</th></tr>${data.platforms.map(p=>`<tr><td>${escapeHTML(names[p.platform])}</td><td>${p.newCount}</td><td>${p.total}</td></tr>`).join('')}</table><h2 style="font-size:20px">New applicants’ reasons / test interests</h2>${data.reasons.length?`<ul>${data.reasons.map(r=>`<li>${escapeHTML(r.label)}: ${r.count}</li>`).join('')}</ul>`:'<p>No new survey selections.</p>'}<p><a style="color:#0071e3" href="https://audiolounge.app/beta/stats/">Open Beta Dashboard</a></p><p style="font-size:14px;color:#6e6e73">Test applications are excluded. Applicants may choose up to two reasons. Provider acceptance does not confirm inbox delivery. No applicant emails or free-text answers are included.</p></div></div>`};
}
// Existing five-minute Cron checks the persisted deadline; no desktop job is needed.
export async function runBetaDigest(env,now=Date.now(),fetcher=fetch) {
  if(!env.BETA_DB || !env.RESEND_API_KEY) return 'unconfigured';
  const db=env.BETA_DB,lease=now+120000;
  const state=await db.prepare('UPDATE beta_digest_state SET lease_until=? WHERE id=1 AND lease_until<=? AND (active_report_id IS NOT NULL OR next_due_at<=?) RETURNING *').bind(lease,now,now).first();
  if(!state)return 'not_due';
  try {
    let report=state.active_report_id ? await db.prepare('SELECT * FROM beta_digest_reports WHERE id=?').bind(state.active_report_id).first() : null;
    if(!report) {
      const data=await collectDigest(db,state.last_period_end,now);
      if(!data.newCount && !data.issues) {
        await db.prepare('UPDATE beta_digest_state SET last_period_end=?,next_due_at=?,lease_until=0,active_report_id=NULL WHERE id=1 AND lease_until=?').bind(now,now+INTERVAL,lease).run();
        return 'skipped';
      }
      report={id:crypto.randomUUID(),period_start:state.last_period_end,period_end:now,payload:JSON.stringify(digestEmail(data)),attempts:0,next_attempt_at:0,status:'pending'};
      await db.batch([
        db.prepare("INSERT INTO beta_digest_reports(id,period_start,period_end,payload,status) VALUES(?,?,?,?,'pending')").bind(report.id,report.period_start,report.period_end,report.payload),
        db.prepare('UPDATE beta_digest_state SET active_report_id=? WHERE id=1 AND lease_until=?').bind(report.id,lease),
      ]);
    }
    if(report.attempts>=6 || now-report.period_end>=RETRY_WINDOW) {
      await db.batch([
        db.prepare("UPDATE beta_digest_reports SET status='exhausted' WHERE id=?").bind(report.id),
        // Preserve the last successful boundary so the next summary includes missed signups.
        db.prepare('UPDATE beta_digest_state SET active_report_id=NULL,next_due_at=?,lease_until=0 WHERE id=1 AND lease_until=?').bind(Math.max(now,report.period_end+INTERVAL),lease),
      ]);
      return 'exhausted';
    }
    if(report.next_attempt_at>now)return 'cooldown';
    await db.prepare("UPDATE beta_digest_reports SET status='sending',attempts=attempts+1 WHERE id=?").bind(report.id).run();
    try {
      const response=await fetcher('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${env.RESEND_API_KEY}`,'Content-Type':'application/json','Idempotency-Key':`beta-summary-v1-${report.id}`},body:report.payload,signal:AbortSignal.timeout(15000)});
      const result=await response.json();
      if(!response.ok || typeof result.id!=='string' || !result.id)throw new Error('provider');
      await db.batch([
        db.prepare("UPDATE beta_digest_reports SET status='sent',resend_id=?,sent_at=?,last_error=NULL WHERE id=?").bind(result.id,now,report.id),
        db.prepare('UPDATE beta_digest_state SET last_period_end=?,next_due_at=?,active_report_id=NULL,lease_until=0 WHERE id=1 AND lease_until=?').bind(report.period_end,report.period_end+INTERVAL,lease),
      ]);
      return 'sent';
    }catch {
      await db.prepare("UPDATE beta_digest_reports SET status='failed',last_error='delivery_unconfirmed',next_attempt_at=? WHERE id=? AND status!='sent'").bind(now+Math.min(3600000,60000*2**(report.attempts+1)),report.id).run();
      return 'failed';
    }
  }finally {
    await db.prepare('UPDATE beta_digest_state SET lease_until=0 WHERE id=1 AND lease_until=?').bind(lease).run();
  }
}
