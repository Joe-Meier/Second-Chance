// GET /api/date-ideas?zip=11249
// Vercel picks this file up automatically as a serverless function.

import { getDateIdeas } from "../lib/date-ideas.js";

// A light per-IP limit so one visitor (or bot) can't run up the Google bill.
// It only lives as long as the function instance, so also set a daily quota
// in Google Cloud.
const LIMIT = Number(process.env.DATE_IDEAS_LIMIT_PER_HOUR || 30);
const hits = new Map();

export default async function handler(req, res) {
  const origin = req.headers.origin;
  const allowed = (process.env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (origin && allowed.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") {
    res.setHeader("Access-Control-Allow-Methods", "GET");
    return res.status(204).end();
  }
  if (req.method !== "GET") return res.status(405).json({ error: "method_not_allowed" });

  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
  if (overLimit(ip)) return res.status(429).json({ error: "slow_down", message: "That's a lot of backup dates. Try again in a bit." });

  const zip = new URL(req.url, "http://localhost").searchParams.get("zip");
  const { status, body } = await getDateIdeas(zip);
  return res.status(status).json(body);
}

function overLimit(ip) {
  const now = Date.now();
  const hour = 60 * 60 * 1000;
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v.start > hour) hits.delete(k);
  const entry = hits.get(ip);
  if (!entry || now - entry.start > hour) {
    hits.set(ip, { start: now, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > LIMIT;
}
