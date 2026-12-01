// Authenticated scanner snapshot commit. No order execution or delivery here.
export async function commitV7(request, env) {
 const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
 let x; try{x=await request.json()}catch{return reply({error:'INVALID_JSON'},400)}
 const now=Math.floor(Date.now()/1000), {market,candle,version,state,setups=[],entries=[]}=x||{};
 const integer=Number.isSafeInteger, obj=v=>v&&typeof v==='object'&&!Array.isArray(v), side=v=>['LONG','SHORT'].includes(v);
 const id=v=>typeof v==='string'&&v.length>0&&v.length<=2048;
 const time=v=>integer(v)&&v>0&&v%300===0;
 const validSetup=s=>obj(s)&&id(s.setupId)&&s.market===market&&side(s.side)&&Number.isFinite(s.low)&&Number.isFinite(s.high)&&s.low>0&&s.high>=s.low&&['BREAKOUT','RETEST'].includes(s.stage)&&time(s.startedAt)&&time(s.lastTime)&&time(s.expiresAt)&&s.startedAt<=s.lastTime&&s.lastTime<=candle&&s.expiresAt>=candle;
 const validEntry=e=>obj(e)&&id(e.setupId)&&e.market===market&&side(e.side)&&['AGGRESSIVE','CONFIRMATION'].includes(e.entryMethod)&&e.time===candle&&e.filtersPassed===true;
 if(!['BTCUSD','ETHUSD','XAUTUSD','SLVONUSD','SOLUSD'].includes(market)||!time(candle)||candle>now||!integer(version)||version<0||!obj(state)||!Array.isArray(setups)||setups.length>100||!setups.every(validSetup)||new Set(setups.map(s=>s.setupId)).size!==setups.length||!Array.isArray(entries)||entries.length>20||!entries.every(validEntry)||new Set(entries.map(e=>e.setupId)).size!==entries.length||JSON.stringify(x).length>200000)return reply({error:'INVALID_V7_SNAPSHOT'},400);
 // Every mutation is guarded by the same old version, inside a single batch.
 const gate=`COALESCE((SELECT version FROM v7_market_state WHERE market=?),0)=? AND COALESCE((SELECT last_candle FROM v7_market_state WHERE market=?),0)<?`;
 const g=[market,version,market,candle], q=(sql,...args)=>env.DB.prepare(sql).bind(...args), batch=[];
 batch.push(q(`DELETE FROM v7_frozen_setups WHERE market=? AND ${gate}`,market,...g));
 for(const s of setups)batch.push(q(`INSERT INTO v7_frozen_setups(setup_id,market,side,zone_low,zone_high,stage,started_at,last_candle,expires_at,body,updated_at) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ${gate}`,s.setupId,market,s.side,s.low,s.high,s.stage,s.startedAt,s.lastTime,s.expiresAt,JSON.stringify(s),now,...g));
 for(const e of entries){
  for(const channel of ['TELEGRAM','MOBILE_PUSH'])batch.push(q(`INSERT INTO v7_notification_outbox(notification_id,event_id,market,channel,status,attempts,body,created_at,updated_at) SELECT ?,?,?,?,'PENDING',0,?,?,? WHERE ${gate} AND NOT EXISTS(SELECT 1 FROM v7_accepted_entries WHERE setup_id=?) ON CONFLICT(event_id,channel) DO NOTHING`,JSON.stringify([e.setupId,channel]),e.setupId,market,channel,JSON.stringify(e),now,now,...g,e.setupId));
  batch.push(q(`INSERT INTO v7_accepted_entries(setup_id,market,side,entry_method,candle_time,accepted_at,body) SELECT ?,?,?,?,?,?,? WHERE ${gate} ON CONFLICT(setup_id) DO NOTHING`,e.setupId,market,e.side,e.entryMethod,candle,now,JSON.stringify(e),...g));
 }
 batch.push(q(`INSERT INTO v7_market_state(market,last_candle,version,body,updated_at) SELECT ?,?,?,?,? WHERE ${gate} ON CONFLICT(market) DO UPDATE SET last_candle=excluded.last_candle,version=excluded.version,body=excluded.body,updated_at=excluded.updated_at`,market,candle,version+1,JSON.stringify(state),now,...g));
 const result=await env.DB.batch(batch), updated=result.at(-1).meta.changes===1;
 return reply({success:updated,updated,version:updated?version+1:version,error:updated?null:'STALE_VERSION_OR_CANDLE'},updated?200:409);
}
