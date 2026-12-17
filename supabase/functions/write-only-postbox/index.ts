// Supabase Edge Function Template: write-only-postbox
// Accepts authenticated Write-Only events from external workers with zero read access.
// Deploy: supabase functions deploy write-only-postbox --no-verify-jwt
// Required Secret: POSTBOX_INGEST_TOKEN (compared in constant time against x-ingest-token).

const MAX_BODY_BYTES = 16 * 1024;

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-ingest-token",
  "Cache-Control": "no-store",
};

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

function jsonRes(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonRes({ ok: false, error: "Method Not Allowed" }, 405);
  }

  const expectedToken = Deno.env.get("POSTBOX_INGEST_TOKEN") || "";
  if (!expectedToken) {
    return jsonRes({ ok: false, error: "Server token not configured" }, 500);
  }

  const provided = (req.headers.get("x-ingest-token") || "").trim();
  if (!provided || !constantTimeEqual(provided, expectedToken)) {
    return jsonRes({ ok: false, error: "Unauthorized" }, 401);
  }

  const rawBytes = new Uint8Array(await req.arrayBuffer());
  if (rawBytes.byteLength === 0 || rawBytes.byteLength > MAX_BODY_BYTES) {
    return jsonRes({ ok: false, error: `Payload size must be 1..${MAX_BODY_BYTES} bytes` }, 413);
  }

  let payload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(rawBytes));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonRes({ ok: false, error: "JSON object required" }, 400);
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return jsonRes({ ok: false, error: "Invalid JSON" }, 400);
  }

  const agentName = String(payload.agent_name || "").trim();
  const title = String(payload.title || "").trim();
  if (!agentName || !title) {
    return jsonRes({ ok: false, error: "Missing required fields: agent_name, title" }, 422);
  }

  // Insert into an append-only / idempotent postbox RPC or table using service credentials
  // server-side without ever returning historical DB rows to the external caller.
  return jsonRes(
    {
      ok: true,
      accepted: true,
      agent_name: agentName,
      received_at: new Date().toISOString(),
    },
    202,
  );
});
