import { NextResponse } from "next/server";

const engineBaseUrl = process.env.BEST_INPUT_ENGINE_URL ?? "http://127.0.0.1:8765";
const timeoutMs = 1500;

async function fetchWithTimeout(url: string, init: RequestInit) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.raw !== "string") {
    return NextResponse.json({ status: "bad_request" }, { status: 400 });
  }

  try {
    const [health, decoded] = await Promise.all([
      fetchWithTimeout(`${engineBaseUrl}/health`, { method: "GET" }),
      fetchWithTimeout(`${engineBaseUrl}/decode`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          raw: body.raw,
          options: { max_candidates: 5 }
        })
      })
    ]);

    if (!decoded.ok) {
      return NextResponse.json({ status: "error", offline: true }, { status: 502 });
    }

    const healthPayload = health.ok ? await health.json().catch(() => ({})) : {};
    const decodePayload = await decoded.json();
    return NextResponse.json({
      ...decodePayload,
      baseline:
        typeof healthPayload.baseline === "string"
          ? healthPayload.baseline
          : "local",
      offline: false
    });
  } catch {
    return NextResponse.json({ status: "offline", offline: true }, { status: 502 });
  }
}
