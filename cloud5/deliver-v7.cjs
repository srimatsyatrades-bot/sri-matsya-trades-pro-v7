const env=process.env;
async function main(){
 const base=new URL(env.WORKER_URL);if(base.protocol!=='https:'||!env.ADMIN_TOKEN)throw Error('Missing Worker configuration');
 async function call(path,body){const r=await fetch(new URL('/v7/notifications/'+path,base),{method:'POST',headers:{Authorization:'Bearer '+env.ADMIN_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Queue HTTP '+r.status);return r.json()}
 let push,sub;
 if(env.V7_PUSH_SUBSCRIPTION&&env.V7_VAPID_PUBLIC&&env.V7_VAPID_PRIVATE&&env.V7_VAPID_SUBJECT){push=require('web-push');sub=JSON.parse(env.V7_PUSH_SUBSCRIPTION);if(new URL(sub.endpoint).protocol!=='https:')throw Error('Invalid push endpoint');push.setVapidDetails(env.V7_VAPID_SUBJECT,env.V7_VAPID_PUBLIC,env.V7_VAPID_PRIVATE)}
 for(const channel of ['TELEGRAM','MOBILE_PUSH']){
  if(channel==='TELEGRAM'&&(!env.V7_TELEGRAM_TOKEN||!env.V7_TELEGRAM_CHAT_ID)||channel==='MOBILE_PUSH'&&!push){console.log(channel,'NOT CONFIGURED; queue preserved');continue}
  for(let i=0;i<10;i++){
   const {job,token}=await call('claim',{channel});if(!job)break;
   let result='RETRY',error='NETWORK_OR_TIMEOUT',retryAfter=0;
   try{
    const e=JSON.parse(job.body), title='SRI MATSYA TRADES PRO V7',body=`${e.market} | ${e.side} | ${e.entryMethod}\n5m confirmed setup | ${new Date(e.time*1000).toISOString()}\nPrice: ${e.price??'N/A'}\nAlerts only. No automatic orders.`;
    if(channel==='TELEGRAM'){
     const r=await fetch('https://api.telegram.org/bot'+env.V7_TELEGRAM_TOKEN+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:env.V7_TELEGRAM_CHAT_ID,text:title+'\n'+body}),signal:AbortSignal.timeout(15000)});
     const j=await r.json();if(r.ok&&j.ok)result='SENT';else{error='TELEGRAM_HTTP_'+r.status;retryAfter=j.parameters?.retry_after||0;if(r.status>=400&&r.status<500&&r.status!==429)result='FAILED'}
    }else{await push.sendNotification(sub,JSON.stringify({title,body,tag:job.notification_id}),{TTL:300,timeout:15000});result='SENT'}
   }catch(e){if(Number.isInteger(e.statusCode)){error='PUSH_HTTP_'+e.statusCode;if(e.statusCode>=400&&e.statusCode<500&&e.statusCode!==429)result='FAILED'}}
   await call('ack',{id:job.notification_id,token,result,error,retryAfter});console.log(channel,result);if(result!=='SENT')process.exitCode=1;
  }
 }
}
main().catch(()=>{console.error('V7 delivery configuration or queue failure');process.exitCode=1});
