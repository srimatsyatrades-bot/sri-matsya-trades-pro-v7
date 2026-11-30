(function(root){
function scan(a,rows, cfg={}){
 const list=[], add=(name,value,enabled=true)=>list.push({name,value:Number.isFinite(value)?value:null,enabled});
 const keys=['P','BC','TC','H','L','C','O',...Array.from({length:5},(_,i)=>['R','S','MR','MS'].map(k=>k+(i+1))).flat()];
 for(const k of ['D','W','M','Y'])for(const n of keys)add(k+'-'+n,a.levels?.[k]?.[n],(cfg.cpr||['D','W','M','Y']).includes(k));
 for(const k of [5,15,60,240])for(const n of ['H','L','M'])add('ORB'+k+'-'+n,a.orb?.[k]?.[n],(cfg.orb||[5,15,60,240]).includes(k));
 for(const k of [21,50,200])add('EMA'+k,a.ema?.[k]);
 for(const [n,k] of [['WMA12 High','w12High'],['WMA12 Close','w12'],['WMA12 Low','w12Low'],['WMA144','w144'],['VWAP','vwap']])add(n,a[k]);
 for(const k of ['upper','basis','lower'])add('DC '+k,a.dc?.[k]);
 const price=a.price, tol=Number.isFinite(a.atr)&&a.atr>0?a.atr*.1:0;
 const available=list.filter(l=>l.enabled&&l.value!==null&&l.value>0&&Number.isFinite(price)&&price>0).map(l=>({...l,distance:l.value-price,percent:price!==0?(l.value-price)/price*100:null})).sort((x,y)=>x.value-y.value);
 const support=available.filter(l=>l.distance<0).reverse(), resistance=available.filter(l=>l.distance>0), atPrice=available.filter(l=>l.distance===0);
 const clusters=[];for(const l of available){const c=clusters.at(-1);if(c&&l.value-c[0].value<=tol)c.push(l);else clusters.push([l]);}
 const names=new Set(available.map(l=>l.name));const events=(a.triggers||[]).filter(x=>names.has(x.name.replace(/ RETEST$/,''))&&/^(D-|W-|M-|Y-|ORB)/.test(x.name)).map(x=>({name:x.name.replace(/ RETEST$/,''),dir:x.dir,type:x.name.endsWith(' RETEST')?'RETEST':'BREAKOUT'}));
 return {total:list.length,list,available,support,resistance,atPrice,confluence:clusters.filter(c=>c.length>1).sort((x,y)=>Math.abs(x[0].distance)-Math.abs(y[0].distance)),events,tolerance:tol};
}
const api={scan};if(typeof module!=='undefined')module.exports=api;else root.Stage4=api;
})(globalThis);
