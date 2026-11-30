(function(root){
const multipliers=[0.8,1,1.2,1.5,2];
function multiplier(v){return multipliers.includes(Number(v))?Number(v):1.2;}
function summarize(a,stale=false){
 const c=a.channelStatus||{}, ready=[a.price,a.w12High,a.w12,a.w12Low].every(Number.isFinite)&&a.w12Low<=a.w12&&a.w12<=a.w12High;
 const m=multiplier(a.volumeMultiplier), validVolume=Number.isFinite(a.volume)&&Number.isFinite(a.volumeMA)&&a.volumeMA>0;
 const regime=!ready||stale?'UNAVAILABLE':c.choppy?'CHOPPY / SIDEWAYS':a.price>a.w12High?'BULLISH':a.price<a.w12Low?'BEARISH':'SIDEWAYS / INSIDE CHANNEL';
 const events=[];if(ready&&!stale){if(c.earlyLong)events.push('Early bullish');if(c.earlyShort)events.push('Early bearish');if(c.longExitWarning)events.push('Long exit warning');if(c.shortExitWarning)events.push('Short exit warning');if(c.high===1)events.push('Upper channel breakout');if(c.low===-1)events.push('Lower channel breakout');if(c.close)events.push('Close-line cross '+(c.close===1?'up':'down'));}
 return {regime,events,volumeMultiplier:m,required:validVolume?a.volumeMA*m:null,ratio:validVolume?a.volume/a.volumeMA:null,volumeStatus:stale||!validVolume?'UNAVAILABLE':a.volume>=a.volumeMA*m?'PASS':'WAIT',entry:stale||!ready?'WAIT':a.signalDir===1?'BUY':a.signalDir===-1?'SELL':'WAIT',strength:stale||!ready?'WAIT':a.strength||'WAIT'};
}
const api={multipliers,multiplier,summarize};if(typeof module!=='undefined')module.exports=api;else root.Stage2=api;
})(globalThis);
