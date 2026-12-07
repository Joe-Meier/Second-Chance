import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DATE_IDEAS_LIMIT_PER_HOUR = "3";
process.env.ALLOWED_ORIGINS = "https://joe-meier.github.io";
delete process.env.GOOGLE_MAPS_API_KEY;
const { default: handler } = await import("../api/date-ideas.js");

function call({ url = "/api/date-ideas?zip=11249", method = "GET", headers = {} } = {}) {
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(b) { this.body = b; return this; },
    end() { return this; },
  };
  return handler({ url, method, headers }, res).then(() => res);
}

test("reads the ZIP from the query string and never caches", async () => {
  const res = await call({ headers: { "x-forwarded-for": "1.1.1.1" } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.source, "sample");
  assert.equal(res.body.zip, "11249");
  assert.equal(res.headers["cache-control"], "no-store");
});

test("only allowed origins get a CORS header", async () => {
  const ok = await call({ headers: { origin: "https://joe-meier.github.io", "x-forwarded-for": "2.2.2.2" } });
  assert.equal(ok.headers["access-control-allow-origin"], "https://joe-meier.github.io");
  const no = await call({ headers: { origin: "https://example.com", "x-forwarded-for": "2.2.2.2" } });
  assert.equal(no.headers["access-control-allow-origin"], undefined);
});

test("rate limits one IP", async () => {
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await call({ headers: { "x-forwarded-for": "9.9.9.9" } })).statusCode);
  assert.deepEqual(codes, [200, 200, 200, 429, 429]);
});

test("rejects other methods", async () => {
  assert.equal((await call({ method: "POST", headers: { "x-forwarded-for": "3.3.3.3" } })).statusCode, 405);
});
