
const { scanMarket } = require('../cloud-scan5.cjs');
const A = require('../strategy3a');
const B = require('../scanner4b');
const C = require('../scanner4c');
const V7 = require('./v7-snapshot.cjs');

async function main() {
  const base = process.env.WORKER_URL;
  const token = process.env.ADMIN_TOKEN;

  if (!base || !token || !base.startsWith('https://')) {
    throw Error('Missing secure Worker configuration');
  }

  async function call(path, body) {
    const r = await fetch(
      base.replace(/\/$/, '') + path,
      {
        method: body ? 'POST' : 'GET',
        headers: {
          Authorization: 'Bearer ' + token,
          'Content-Type': 'application/json'
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(30000)
      }
    );

    if (!r.ok) {
      throw Error('Worker HTTP ' + r.status);
    }

    return r.json();
  }

  const previous = await call('/state');
  const v7 = await call('/v7/state');
  const marketStates = new Map(v7.markets.map(x => [x.market,x]));
  const t = Math.floor(Date.now() / 1000) - 15;

  const stats = {
    scanned: 0,
    saved: 0,
    duplicate: 0,
    unavailable: 0,
    events: 0,
    errors: 0
  };

  for (const symbol of B.markets.filter(x => x !== "OILUSD")) {
    try {
      const m = await scanMarket(
        symbol,
        t,
        A.frames,
        'SMART',
        [300, 900]
      );

      const snap = V7.snapshot(m, marketStates.get(symbol), t);
      if (snap) {
        const saved = await call("/v7/commit", snap);
        if (!saved.success) throw Error("V7 commit failed");
        console.log("V7 STATE SAVED", symbol, "entries", snap.entries.length);
      }
      for (const r of m.results) {
        stats.scanned++;

        const key = symbol + ':' + r.tf;
        const current = C.state(m, r);
        const old = previous[key];

        console.log(
          symbol,
          r.tf / 60 + 'm',
          current.trend,
          current.regime,
          r.decision
        );

        if (
          current.condition === 'DATA UNAVAILABLE' ||
          !Number.isSafeInteger(r.candleEnd) ||
          r.candleEnd <= 0 ||
          r.candleEnd > t ||
          r.candleEnd % r.tf !== 0
        ) {
          stats.unavailable++;
          console.log('SKIP: DATA UNAVAILABLE', key);
          continue;
        }

        if (old && old.end >= r.candleEnd) {
          stats.duplicate++;
          console.log('SKIP: OLD OR DUPLICATE', key);
          continue;
        }

        const state = {
          ...current,
          end: r.candleEnd
        };

        const res = await call('/commit', {
          key,
          state
        });

        if (res.success !== true) {
          throw Error('Invalid commit response');
        }

        if (res.updated) {
          previous[key] = state;
          stats.saved++;
          console.log('STATE SAVED', key);
        } else {
          stats.duplicate++;
          console.log('SERVER DUPLICATE BLOCKED', key);
        }

        if (res.eventCreated) {
          stats.events++;
          console.log('CONDITION CHANGE SAVED', key);
        }
      }

    } catch (e) {
      stats.errors++;
      console.error(symbol, e.message);
      process.exitCode = 1;
    }
  }

  console.log('------------------------------');
  console.log('SCANNER SUMMARY');
  console.log(JSON.stringify(stats, null, 2));
  console.log('NO AUTOMATIC ORDERS');
}

main().catch(e => {
  console.error(e.message);
  process.exitCode = 1;
});
