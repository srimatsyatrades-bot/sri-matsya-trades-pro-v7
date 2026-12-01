const M=require('../master35'), U=require('../unified61'), F=require('../frozenzones61'), E=require('../entryguard61');
const settings=require('../alert-settings61.json');
function snapshot(m, previous, now, deps={M,U,F,E}) {
 const candle=Math.floor(now/300)*300, r=m.results.find(x=>x.tf===300);
 if(m.errors.length||!r||r.candleEnd!==candle||!m.series||previous?.lastCandle>=candle) return null;
 const rows=deps.M.features(m.series[300]||[]), last=rows.at(-1), prior=rows.at(-2);
 if(!last||!prior||last.time+300!==candle||prior.time+300!==last.time||![last.atr,prior.atr].every(x=>Number.isFinite(x)&&x>0))return null;
 const zones=deps.U.snapshot(m.series,candle-300,settings);
 if(zones.missing.length)return null;
 const old=previous?.state?.frozen||deps.F.create();
 const next=deps.F.update(old,m.symbol,rows,zones.zones,settings,now);
 const setups=next.state.setups.map(s=>({...s,setupId:JSON.stringify([s.market,s.key,s.startedAt,s.low,s.high])}));
 let guard=deps.E.create(); const entries=[];
 for(const event of next.events){
  const candidate=r.candidates.find(c=>c.side===event.side);
  // Conservative: preserve ALL existing strategy requirements, including fresh crossover.
  const passed=r.decision===event.side&&candidate?.eligible===true;
  const result=deps.E.evaluate(guard,event,passed,now);guard=result.state;
  if(result.accepted)entries.push({...guard.accepted.at(-1),filtersPassed:true,price:event.price,target:candidate.target});
 }
 if(setups.length>100||entries.length>20)throw Error('V7 snapshot exceeds atomic limits');
 return {market:m.symbol,candle,version:previous?.version||0,state:{frozen:next.state,decision:r.decision},setups,entries};
}
module.exports={snapshot};
