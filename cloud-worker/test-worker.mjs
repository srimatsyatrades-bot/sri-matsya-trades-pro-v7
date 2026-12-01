
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import worker from "./worker.mjs";

const db = new DatabaseSync(":memory:");

db.exec(`
  CREATE TABLE scanner5_state (
    key TEXT PRIMARY KEY,
    candle INTEGER NOT NULL,
    body TEXT NOT NULL
  );

  CREATE TABLE scanner5_events (
    id TEXT PRIMARY KEY,
    body TEXT NOT NULL,
    created INTEGER NOT NULL
  );
`);

const DB = {
  prepare(sql) {
    function wrap(args = []) {
      return {
        bind: (...values) => wrap(values),
        first: async () =>
          db.prepare(sql).get(...args),
        all: async () => ({
          results: db.prepare(sql).all(...args)
        }),
        run: () => ({
          meta: {
            changes: Number(
              db.prepare(sql).run(...args).changes
            )
          }
        })
      };
    }

    return wrap();
  },

  async batch(statements) {
    db.exec("BEGIN IMMEDIATE");

    try {
      const result = statements.map(s => s.run());
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
};

const env = {
  DB,
  ADMIN_TOKEN: "LOCAL_TEST_ONLY"
};

let passed = 0;

function test(actual, expected, name) {
  assert.deepEqual(actual, expected);
  passed++;
  console.log("PASS:", name);
}

async function call(path, body, token = env.ADMIN_TOKEN) {
  const response = await worker.fetch(
    new Request("https://local.test" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json"
      },
      body: body === undefined
        ? undefined
        : JSON.stringify(body)
    }),
    env
  );

  return {
    status: response.status,
    body: await response.json()
  };
}

const t = Math.floor(Date.now() / 300000) * 300 - 3600;

const key = "BTCUSD:300";

function state(end, trend = "BULLISH", regime = "CLEAR") {
  return {
    end,
    trend,
    regime,
    condition: regime === "CHOPPY" ? "CHOPPY" : trend
  };
}

async function commit(s, extra = {}) {
  return call("/commit", {
    key,
    state: s,
    ...extra
  });
}

function count(table) {
  return db.prepare(
    "SELECT COUNT(*) AS n FROM " + table
  ).get().n;
}

let r;

r = await call("/health");
test(r.status, 200, "Health API");
test(r.body.database, "CONNECTED", "Database connected");

r = await call("/state", undefined, "WRONG_TOKEN");
test(r.status, 401, "Unauthorized read blocked");

r = await call("/commit", {
  key,
  state: state(t)
}, "WRONG_TOKEN");

test(r.status, 401, "Unauthorized write blocked");

r = await commit(state(t));
console.log(JSON.stringify(r));
test(r.status, 200, "First commit");
test(r.body.updated, true, "First state saved");
test(r.body.eventCreated, false, "No first scan alert");
test(count("scanner5_state"), 1, "One state row");
test(count("scanner5_events"), 0, "No initial event");

r = await commit(state(t));
test(r.body.updated, false, "Duplicate candle blocked");

r = await commit(state(t, "BEARISH"));
test(r.body.updated, false, "Same candle conflict blocked");

r = await commit(state(t - 300));
test(r.body.updated, false, "Old candle blocked");

r = await commit(state(t + 300));
test(r.body.updated, true, "New candle saved");
test(r.body.eventCreated, false, "Unchanged condition");

r = await commit(state(t + 600, "BEARISH"));
test(r.body.updated, true, "Trend change saved");
test(r.body.eventCreated, true, "Trend event created");
test(count("scanner5_events"), 1, "One trend event");

r = await commit(state(t + 600, "BEARISH"));
test(r.body.updated, false, "Repeated commit blocked");
test(count("scanner5_events"), 1, "Duplicate event blocked");

r = await commit(state(t + 900, "BEARISH", "CHOPPY"));
test(r.body.eventCreated, true, "Choppy event created");
test(count("scanner5_events"), 2, "Two unique events");

r = await commit(state(t + 1200, "BULLISH"), {
  event: { fake: true }
});

test(r.body.eventCreated, true, "Server generated event");

const event = JSON.parse(
  db.prepare(
    "SELECT body FROM scanner5_events WHERE id = ?"
  ).get(key + ":" + (t + 1200)).body
);

test(event.from.condition, "CHOPPY", "Correct previous state");
test(event.to.condition, "BULLISH", "Correct new state");
test(event.fake, undefined, "Fake client event ignored");

r = await commit(state(t + 1201));
test(r.status, 400, "Unaligned candle blocked");

r = await commit(state(t + 86400));
test(r.status, 400, "Future candle blocked");

r = await commit(state(t + 1500, "DATA UNAVAILABLE"));
test(r.status, 400, "Unavailable data blocked");

r = await commit({
  ...state(t + 1500),
  condition: "BEARISH"
});

test(r.status, 400, "Invalid condition blocked");

db.exec(`
  CREATE TRIGGER force_failure
  BEFORE UPDATE ON scanner5_state
  BEGIN
    SELECT RAISE(ABORT, 'TEST_ROLLBACK');
  END;
`);

const before = count("scanner5_events");

r = await commit(state(t + 1500, "BEARISH"));

test(r.status, 500, "Forced transaction failure");
test(count("scanner5_events"), before, "Event rollback");

db.exec("DROP TRIGGER force_failure");

r = await call("/state");

test(r.body[key].end, t + 1200, "State rollback");
test(r.body[key].trend, "BULLISH", "Original state preserved");

r = await call("/v7/commit", {});
test(r.status, 400, "Invalid V7 snapshot blocked");

db.exec(`CREATE TABLE v7_market_state(market TEXT PRIMARY KEY,last_candle INTEGER,version INTEGER,body TEXT,updated_at INTEGER);
CREATE TABLE v7_frozen_setups(setup_id TEXT PRIMARY KEY,market TEXT,side TEXT,zone_low REAL,zone_high REAL,stage TEXT,started_at INTEGER,last_candle INTEGER,expires_at INTEGER,body TEXT,updated_at INTEGER);
CREATE TABLE v7_accepted_entries(setup_id TEXT PRIMARY KEY,market TEXT,side TEXT,entry_method TEXT,candle_time INTEGER,accepted_at INTEGER,body TEXT);
CREATE TABLE v7_notification_outbox(notification_id TEXT PRIMARY KEY,event_id TEXT,market TEXT,channel TEXT,status TEXT,attempts INTEGER,body TEXT,created_at INTEGER,updated_at INTEGER,sent_at INTEGER,next_retry_at INTEGER,lease_until INTEGER,claim_token TEXT,last_error TEXT,UNIQUE(event_id,channel));`);
const snap={market:'BTCUSD',candle:t,version:0,state:{},setups:[],entries:[]};
r=await call('/v7/commit',snap);test(r.status,200,'V7 first commit');
r=await call('/v7/commit',snap);test(r.status,409,'V7 duplicate blocked');
const setup={setupId:'test-1',market:'BTCUSD',side:'LONG',low:100,high:101,stage:'RETEST',startedAt:t,lastTime:t+300,expiresAt:t+900};
const entry={setupId:'test-1',market:'BTCUSD',side:'LONG',entryMethod:'CONFIRMATION',time:t+300,filtersPassed:true};
const next={...snap,candle:t+300,version:1,setups:[setup],entries:[entry]};
r=await call('/v7/commit',next);test(r.status,200,'V7 atomic snapshot');
test(count('v7_frozen_setups'),1,'Frozen setup persisted');test(count('v7_accepted_entries'),1,'Entry persisted');test(count('v7_notification_outbox'),2,'Two outbox rows');
r=await call('/v7/commit',{...next,candle:t+600,version:2,entries:[{...entry,time:t+600}]});test(r.status,200,'V7 next candle');test(count('v7_notification_outbox'),2,'Duplicate outbox blocked');
db.exec(`CREATE TRIGGER v7_fail BEFORE UPDATE ON v7_market_state BEGIN SELECT RAISE(ABORT,'rollback'); END;`);
r=await call('/v7/commit',{...snap,candle:t+900,version:3});test(r.status,500,'V7 forced failure');test(count('v7_frozen_setups'),1,'V7 frozen rollback');

const claim=()=>call('/v7/notifications/claim',{channel:'TELEGRAM'});
let c=await claim();test(c.status,200,'Delivery claim');test(c.body.job.attempts,1,'Attempt counted');
let d=await claim();test(d.body.job,null,'Active lease blocks duplicate');
const ack=(result,token=c.body.token)=>call('/v7/notifications/ack',{id:c.body.job.notification_id,token,result});
test((await ack('SENT','wrong')).status,409,'Wrong token blocked');
test((await ack('RETRY')).status,200,'Retry recorded');test((await claim()).body.job,null,'Retry delay enforced');
db.exec("UPDATE v7_notification_outbox SET next_retry_at=0 WHERE channel='TELEGRAM'");c=await claim();test(c.body.job.attempts,2,'Retry claim');
db.exec("UPDATE v7_notification_outbox SET lease_until=0 WHERE channel='TELEGRAM'");const old=c.body.token;c=await claim();test(c.body.job.attempts,3,'Expired lease recovered');test((await ack('SENT',old)).status,409,'Old lease rejected');test((await ack('SENT')).status,200,'Sent acknowledged');test((await claim()).body.job,null,'Sent not resent');
test((await call('/v7/notifications/claim',{channel:'MOBILE_PUSH'},'wrong')).status,401,'Delivery auth required');
let m=await call('/v7/notifications/claim',{channel:'MOBILE_PUSH'});test(m.body.job.channel,'MOBILE_PUSH','Independent push queue');
db.exec("UPDATE v7_notification_outbox SET attempts=5,lease_until=0 WHERE channel='MOBILE_PUSH'");test((await call('/v7/notifications/claim',{channel:'MOBILE_PUSH'})).body.job,null,'Retry cap');test(db.prepare("SELECT status FROM v7_notification_outbox WHERE channel='MOBILE_PUSH'").get().status,'FAILED','Retry exhausted marked failed');
db.close();

console.log("------------------------------");
console.log("TOTAL TESTS PASSED:", passed);
console.log("ATOMIC DATABASE TEST SUCCESS");
console.log("NO PRODUCTION DATABASE CHANGES");
