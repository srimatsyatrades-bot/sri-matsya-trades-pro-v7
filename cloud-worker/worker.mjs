import { delivery } from "./delivery-v7.mjs";
import { commitV7 } from "./atomic-v7.mjs";

const APP = "SRI MATSYA TRADES PRO V7";

const MARKETS = [
  "BTCUSD", "ETHUSD", "XAUTUSD",
  "SLVONUSD", "OILUSD", "SOLUSD"
];

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

async function authorized(request, env) {
  if (!env.ADMIN_TOKEN) return false;

  const h = request.headers.get("Authorization") || "";
  if (!h.startsWith("Bearer ")) return false;

  const enc = new TextEncoder();
  const hash = async value => new Uint8Array(
    await crypto.subtle.digest("SHA-256", enc.encode(value))
  );

  const a = await hash(h.slice(7));
  const b = await hash(env.ADMIN_TOKEN);

  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }

  return diff === 0;
}

async function health(env) {
  const r = await env.DB.prepare(
    "SELECT 1 AS ok"
  ).first();

  return json({
    app: APP,
    stage: "61H-ATOMIC-STATE",
    worker: "ONLINE",
    database: r?.ok === 1 ? "CONNECTED" : "ERROR",
    automaticTrading: false
  });
}

async function dbStatus(env) {
  const tables = [
    "scanner5_state",
    "scanner5_events",
    "v7_market_state",
    "v7_frozen_setups",
    "v7_accepted_entries",
    "v7_notification_outbox"
  ];

  const counts = {};

  for (const table of tables) {
    const r = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM " + table
    ).first();

    counts[table] = r.total;
  }

  return json({
    app: APP,
    database: "CONNECTED",
    tables: counts
  });
}

async function readState(env) {
  const { results } = await env.DB.prepare(
    "SELECT key, body FROM scanner5_state"
  ).all();

  const state = Object.create(null);

  for (const row of results) {
    state[row.key] = JSON.parse(row.body);
  }

  return json(state);
}

async function commit(request, env) {
  let input;

  try {
    input = await request.json();
  } catch {
    return json({ error: "INVALID_JSON" }, 400);
  }

  const key = input?.key;
  const s = input?.state;

  if (typeof key !== "string" || !s) {
    return json({ error: "INVALID_STATE" }, 400);
  }

  const [market, tf] = key.split(":");

  if (
    !MARKETS.includes(market) ||
    !["300", "900"].includes(tf) ||
    key !== market + ":" + tf
  ) {
    return json({ error: "INVALID_MARKET_KEY" }, 400);
  }

  const now = Math.floor(Date.now() / 1000);

  if (
    !Number.isSafeInteger(s.end) ||
    s.end <= 0 ||
    s.end > now ||
    s.end % Number(tf) !== 0
  ) {
    return json({ error: "INVALID_CANDLE" }, 400);
  }

  const trends = [
    "STRONG BULLISH", "STRONG BEARISH",
    "BULLISH", "BEARISH", "SIDEWAYS", "NEUTRAL"
  ];

  if (
    !trends.includes(s.trend) ||
    !["CLEAR", "CHOPPY", "NEUTRAL"].includes(s.regime)
  ) {
    return json({ error: "INVALID_CONDITION" }, 400);
  }

  const condition = s.regime === "CHOPPY"
    ? "CHOPPY"
    : s.trend;

  if (s.condition !== condition) {
    return json({ error: "CONDITION_MISMATCH" }, 400);
  }

  const state = {
    trend: s.trend,
    regime: s.regime,
    condition,
    end: s.end
  };

  const body = JSON.stringify(state);
  const eventId = key + ":" + s.end;

  // Derive events from the actual stored state.
  // Never trust a client-supplied event.

  const insertEvent = env.DB.prepare(`
    INSERT INTO scanner5_events (id, body, created)
    SELECT ?, json_object(
      'key', key,
      'end', ?,
      'from', json(body),
      'to', json(?)
    ), ?
    FROM scanner5_state
    WHERE key = ?
      AND candle < ?
      AND (
        json_extract(body, '$.trend') IS NOT ?
        OR json_extract(body, '$.regime') IS NOT ?
        OR json_extract(body, '$.condition') IS NOT ?
      )
    ON CONFLICT(id) DO NOTHING
  `).bind(
    eventId, s.end, body, now,
    key, s.end, s.trend, s.regime, condition
  );

  const saveState = env.DB.prepare(`
    INSERT INTO scanner5_state (key, candle, body)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      candle = excluded.candle,
      body = excluded.body
    WHERE excluded.candle > scanner5_state.candle
  `).bind(key, s.end, body);

  // Both statements execute in one D1 transaction.
  const results = await env.DB.batch([
    insertEvent,
    saveState
  ]);

  return json({
    success: true,
    updated: results[1].meta.changes > 0,
    eventCreated: results[0].meta.changes > 0,
    key,
    candle: s.end
  });
}

async function readMarketState(env) {
  const { results } = await env.DB.prepare(`
    SELECT market, last_candle, version,
           body, updated_at
    FROM v7_market_state
    ORDER BY market
  `).all();

  return json({
    markets: results.map(r => ({
      market: r.market,
      lastCandle: r.last_candle,
      version: r.version,
      state: JSON.parse(r.body),
      updatedAt: r.updated_at
    }))
  });
}

async function notificationStatus(env) {
  const { results } = await env.DB.prepare(`
    SELECT channel, status, COUNT(*) AS total
    FROM v7_notification_outbox
    GROUP BY channel, status
  `).all();

  return json({ notifications: results });
}

export default {
  async fetch(request, env) {
    try {
      const path = new URL(request.url).pathname;
      const method = request.method;

      if (
        method === "GET" &&
        (path === "/" || path === "/health")
      ) {
        return await health(env);
      }

      if (!(await authorized(request, env))) {
        return json({
          success: false,
          error: "UNAUTHORIZED"
        }, 401);
      }

      if (method === "GET") {
        switch (path) {
          case "/state":
            return await readState(env);
          case "/db-status":
            return await dbStatus(env);
          case "/v7/state":
            return await readMarketState(env);
          case "/v7/notifications":
            return await notificationStatus(env);
        }
      }

      if (method === "POST" && path === "/commit") {
        return await commit(request, env);
      }

      if (method === "POST" && path === "/v7/commit") {
        return await commitV7(request, env);
      }

      if (method === "POST" && ["/v7/notifications/claim", "/v7/notifications/ack"].includes(path)) return await delivery(request, env, path);

      return json({
        success: false,
        error: "NOT_FOUND"
      }, 404);

    } catch {
      return json({
        success: false,
        error: "INTERNAL_SERVER_ERROR"
      }, 500);
    }
  }
};
