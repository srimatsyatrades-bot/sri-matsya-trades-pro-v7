const reply=(x,s=200)=>Response.json(x,{status:s,headers:{'Cache-Control':'no-store'}});
export async function delivery(request,env,path){
 let x;try{x=await request.json()}catch{return reply({error:'INVALID_JSON'},400)}
 const now=Math.floor(Date.now()/1000), q=(s,...a)=>env.DB.prepare(s).bind(...a);
 if(path.endsWith('/claim')){
  if(!['TELEGRAM','MOBILE_PUSH'].includes(x?.channel))return reply({error:'INVALID_CHANNEL'},400);
  const token=crypto.randomUUID();
  const [_,r]=await env.DB.batch([
   q(`UPDATE v7_notification_outbox SET status='FAILED',last_error='RETRY_LIMIT',updated_at=? WHERE channel=? AND attempts>=5 AND (status='PENDING' OR (status='SENDING' AND lease_until<=?))`,now,x.channel,now),
   q(`UPDATE v7_notification_outbox SET status='SENDING',attempts=attempts+1,claim_token=?,lease_until=?,updated_at=? WHERE notification_id=(SELECT notification_id FROM v7_notification_outbox WHERE channel=? AND attempts<5 AND ((status='PENDING' AND COALESCE(next_retry_at,0)<=?) OR (status='SENDING' AND lease_until<=?)) ORDER BY created_at,notification_id LIMIT 1)`,token,now+180,now,x.channel,now,now)
  ]);
  if(!r.meta.changes)return reply({job:null});
  const job=await q('SELECT notification_id,channel,body,attempts FROM v7_notification_outbox WHERE claim_token=?',token).first();
  return reply({job,token});
 }
 if(typeof x?.id!=='string'||typeof x.token!=='string'||!['SENT','RETRY','FAILED'].includes(x.result))return reply({error:'INVALID_ACK'},400);
 const row=await q('SELECT attempts FROM v7_notification_outbox WHERE notification_id=? AND claim_token=? AND status=\'SENDING\'',x.id,x.token).first();
 if(!row)return reply({error:'STALE_CLAIM'},409);
 const status=x.result==='RETRY'?(row.attempts>=5?'FAILED':'PENDING'):x.result;
 const delay=Math.max(60*Math.pow(2,row.attempts-1),Math.min(86400,Math.max(0,Number(x.retryAfter)||0)));
 const [r]=await env.DB.batch([q(`UPDATE v7_notification_outbox SET status=?,updated_at=?,sent_at=?,next_retry_at=?,lease_until=NULL,claim_token=NULL,last_error=? WHERE notification_id=? AND claim_token=? AND status='SENDING'`,status,now,status==='SENT'?now:null,status==='PENDING'?now+delay:null,status==='SENT'?null:String(x.error||'DELIVERY_ERROR').slice(0,80),x.id,x.token)]);
 return reply({success:r.meta.changes===1},r.meta.changes===1?200:409);
}
