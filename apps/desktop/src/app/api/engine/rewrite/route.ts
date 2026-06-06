import { NextResponse } from "next/server";

const engineBaseUrl = process.env.BEST_INPUT_ENGINE_URL ?? "http://127.0.0.1:8765";
const timeoutMs = 6500;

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
  if (!body || typeof body.text !== "string") {
    return NextResponse.json({ status: "bad_request" }, { status: 400 });
  }

  try {
    const rewritten = await fetchWithTimeout(`${engineBaseUrl}/rewrite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: body.text })
    });

    if (!rewritten.ok) {
      return NextResponse.json({ status: "error", offline: true }, { status: 502 });
    }

    const rewritePayload = await rewritten.json();
    return NextResponse.json({ ...rewritePayload, offline: false });
  } catch {
    return NextResponse.json({ status: "offline", offline: true }, { status: 502 });
  }
}
