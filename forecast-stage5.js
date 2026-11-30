(function(root){
const scanner=typeof module!=='undefined'?require('./scanner-stage4'):root.Stage4;
// Advisory only: use the closest edge of each 0.1 ATR zone, never fabricate targets.
function settings(cfg={}){const raw=cfg.smartRR||{}, v=raw.minimum;return {enabled:raw.enabled!==false,minimum:Array.isArray(v)&&v.length===3&&v.every(x=>typeof x==='number'&&Number.isFinite(x)&&x>0)&&v[0]<v[1]&&v[1]<v[2]?v.slice():[1,2,3]};}
function forecast(a,cfg={},stale=false){
 const smart=settings(cfg);
 const valid=Number.isFinite(a.price)&&a.price>0&&Number.isFinite(a.atr)&&a.atr>0;
 const risk=valid?a.atr*1.5:null;
 const trends={entry:a.trend??0,'15m':a.mainTrend??0};
 for(const k of ['D','W','M','Y']){const p=a.levels?.[k];trends[k]=p&&[p.BC,p.TC].every(Number.isFinite)?a.price>Math.max(p.BC,p.TC)?1:a.price<Math.min(p.BC,p.TC)?-1:0:null;}
 const scan=scanner.scan(a,[],cfg);
 function side(dir){const stop=valid?a.price-dir*risk:null;const usable=valid&&!stale&&stop>0;
 const groups=[];if(usable)for(const l of dir===1?scan.resistance:scan.support){const g=groups.at(-1);if(g&&Math.abs(l.value-g[0].value)<=scan.tolerance)g.push(l);else groups.push([l]);}
 const zones=groups.map(g=>({price:g[0].value,distance:Math.abs(g[0].distance),rr:Math.abs(g[0].distance)/risk,sources:g.map(l=>l.name)}));
 const targets=[];let cursor=0;
 for(let i=0;i<3;i++){while(cursor<zones.length&&smart.enabled&&zones[cursor].rr<smart.minimum[i])cursor++;if(cursor>=zones.length)break;const z=zones[cursor++];targets.push({...z,label:'T'+(i+1),obstacles:zones.slice(0,cursor-1)});}
 const obstacles=zones.filter(z=>!targets.some(t=>t.price===z.price)&&(targets.length===0||z.distance<targets.at(-1).distance));
 const status=!usable?'UNAVAILABLE':smart.enabled&&targets.length<3?'WAIT / NO VALID TARGET SET':'ADVISORY';
 return {dir,stop,targets,obstacles,status,aligned:trends.entry===dir&&trends['15m']===dir,confirmed:usable&&a.signalDir===dir,rrTargets:valid?[1,2,3].map(n=>a.price+dir*risk*n):[]};}
 return {entry:a.price,risk,stale,trends,smart,long:side(1),short:side(-1),available:scan.available.length,total:scan.total};
}
function describe(f){if(f.stale)return 'STALE — targets withheld';if(!f.risk)return 'Risk data unavailable';const fmt=x=>Number.isFinite(x)?x.toFixed(2):'N/A';const bias=x=>x===1?'BULLISH':x===-1?'BEARISH':x===0?'NEUTRAL':'N/A';return ['Closed candle reference: '+fmt(f.entry)+' | ATR risk: '+fmt(f.risk),'Trend / CPR bias: '+Object.entries(f.trends).map(([k,v])=>k+' '+bias(v)).join(' | '),'Scanner: '+f.available+'/'+f.total+' valid levels','Smart RR: '+(f.smart.enabled?'ON | '+f.smart.minimum.join('R / ')+'R':'OFF'),...[f.long,f.short].flatMap(s=>[(s.dir===1?'BUY':'SELL')+' | '+(s.confirmed?'Existing signal confirmed':'Scenario only — no entry signal')+' | Entry/15m trend '+(s.aligned?'aligned':'not aligned')+' | SL '+(s.stop>0?fmt(s.stop):'Unavailable'),s.status,...(s.obstacles||[]).map(o=>'Obstacle '+fmt(o.price)+' ('+fmt(o.rr)+'R) | '+o.sources.join(' + ')+' | breakout not confirmed'),...Array.from({length:3},(_,i)=>{const t=s.targets[i];return t?t.label+' '+fmt(t.price)+' | distance '+fmt(t.distance)+' | RR '+fmt(t.rr)+'R | '+t.sources.join(' + ')+(t.obstacles.length?' | intervening zones: '+t.obstacles.length+' (breakout not confirmed)':''):'T'+(i+1)+' unavailable';})])].join('\n');}
const api={forecast,describe,settings};if(typeof module!=='undefined')module.exports=api;else root.Stage5=api;
})(globalThis);
