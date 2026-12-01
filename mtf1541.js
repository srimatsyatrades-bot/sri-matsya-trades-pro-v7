(function(root){
const defs=[['h','WMA12 High','#000000'],['c','WMA12 Close','#000000'],['l','WMA12 Low','#000000'],['w15','WMA15','#FFEB3B'],['h144','WMA144 High','#00FFFF'],['c144','WMA144 Close','#00FFFF'],['l144','WMA144 Low','#00FFFF'],['ema21','EMA21','#00FF00'],['ema50','EMA50','#008000'],['ema200','EMA200','#FF00FF'],['vwap','Session VWAP','#6A6AFF'],['rvol','RVOL','#64748b'],['atr','ATR14','#64748b']];
defs.splice(defs.findIndex(x=>x[0]==="ema50"),0,["ema50h","EMA50 High","#008000"]);defs.splice(defs.findIndex(x=>x[0]==="ema50")+1,0,["ema50l","EMA50 Low","#008000"]);defs.splice(defs.findIndex(x=>x[0]==="ema200"),0,["ema200h","EMA200 High","#FF00FF"]);defs.splice(defs.findIndex(x=>x[0]==="ema200")+1,0,["ema200l","EMA200 Low","#FF00FF"]);
const frames=[180,300,900,1800,3600,7200,14400,21600,86400];
const defaults=()=>({tf:300,adr:20,showADR:true,items:Object.fromEntries(defs.map(([k,n,color])=>[k,{show:true,tf:0,color,width:2}]))});
const resolve=(s,k)=>s.items[k].tf||s.tf;
function adr(rows,now,n){const day=Math.floor(now/86400)*86400;const prev=rows.filter(r=>r.time<day).sort((a,b)=>a.time-b.time).slice(-n),today=rows.find(r=>r.time===day);if(prev.length!==n||!today)return null;const avg=prev.reduce((s,r)=>s+r.high-r.low,0)/n,range=today.high-today.low;return {avg,range,used:avg>0?100*range/avg:null,remaining:Math.max(0,avg-range),open:today.open,high:today.high,low:today.low};}
const api={defs,frames,defaults,resolve,adr};if(typeof module!=='undefined')module.exports=api;else root.MTF1541=api;
})(globalThis);
