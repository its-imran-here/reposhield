import { getPrisma } from "@/lib/db";
import { CleanError } from "@/lib/github/errors";
import { authenticateMachine, ingestEvents } from "@/lib/machines/machines";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const MAX_BODY_BYTES = 256 * 1024;

/**
 * CLI event ingestion. Authenticated by machine bearer token, not by a
 * browser session, so there is deliberately no same-origin check here.
 */
export async function POST(req: Request) {
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return Response.json({ error: "A JSON request is required." }, { status: 415, headers });
  }
  const contentLength = Number(req.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return Response.json({ error: "Request body is too large." }, { status: 413, headers });
  }
  const db = getPrisma();
  if (!db) return Response.json({ error: "Event ingestion needs a connected database." }, { status: 503, headers });
  try {
    const machine = await authenticateMachine(req, db);
    if (!machine) return Response.json({ error: "Invalid or revoked machine token." }, { status: 401, headers });
    const body: unknown = await req.json().catch(() => null);
    if (body === null) return Response.json({ error: "Invalid JSON." }, { status: 400, headers });
    const result = await ingestEvents(db, machine, body);
    return Response.json(result, { headers });
  } catch (error) {
    if (error instanceof CleanError) {
      return Response.json({ error: error.message }, { status: error.status, headers });
    }
    console.error("Could not record CLI events", error);
    return Response.json({ error: "Could not record events." }, { status: 500, headers });
  }
}
