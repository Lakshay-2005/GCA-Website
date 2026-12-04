// Relay for the backend's Gemini calls. The backend runs in a region Google blocks for the
// Gemini API, so it calls this route (hosted in the US) instead. Requires a shared secret.
export const runtime = "nodejs";
export const preferredRegion = "iad1";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const secret = process.env.GEMINI_PROXY_SECRET;
  if (!secret || secret.length < 16 || req.headers.get("x-proxy-secret") !== secret) {
    return new Response("Forbidden", { status: 403 });
  }
  const model = new URL(req.url).searchParams.get("model") ?? "";
  const key = req.headers.get("x-goog-api-key") ?? "";
  if (!/^[a-zA-Z0-9._-]+$/.test(model) || !key) return new Response("Bad request", { status: 400 });
  const upstream = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: await req.text(),
  });
  return new Response(upstream.body, { status: upstream.status, headers: { "Content-Type": upstream.headers.get("content-type") ?? "application/json" } });
}
