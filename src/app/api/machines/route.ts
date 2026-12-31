import { isAdminGitHubId } from "@/lib/admin/access";
import { getPrisma } from "@/lib/db";
import { CleanError } from "@/lib/github/errors";
import { isSameOriginWrite } from "@/lib/github/request-origin";
import { getGitHubToken } from "@/lib/github/session";
import { createMachine, listMachines, machinesOverview } from "@/lib/machines/machines";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(req: Request) {
  const session = await getGitHubToken(req);
  if (!session) return Response.json({ error: "Sign in to continue." }, { status: 401, headers });
  if (!isAdminGitHubId(session.githubId)) {
    return Response.json({ error: "Administrator access is required." }, { status: 403, headers });
  }
  const db = getPrisma();
  if (!db) return Response.json({ error: "Machines need a connected database." }, { status: 503, headers });
  try {
    const machines = await listMachines(db);
    return Response.json({ machines, overview: await machinesOverview(db, machines) }, { headers });
  } catch (error) {
    console.error("Could not list machines", error);
    return Response.json({ error: "Machine data is unavailable. Check the database connection and apply pending migrations." }, { status: 503, headers });
  }
}

export async function POST(req: Request) {
  if (!isSameOriginWrite(req)) {
    return Response.json({ error: "A same-origin JSON request is required." }, { status: 403, headers });
  }
  const session = await getGitHubToken(req);
  if (!session) return Response.json({ error: "Sign in to continue." }, { status: 401, headers });
  if (!isAdminGitHubId(session.githubId)) {
    return Response.json({ error: "Administrator access is required." }, { status: 403, headers });
  }
  const db = getPrisma();
  if (!db) return Response.json({ error: "Machines need a connected database." }, { status: 503, headers });
  try {
    const body: unknown = await req.json().catch(() => null);
    if (body === null) return Response.json({ error: "Invalid JSON." }, { status: 400, headers });
    // The token in this response is the only copy ever shown; only its hash is stored.
    const result = await createMachine(db, body);
    return Response.json(result, { status: 201, headers });
  } catch (error) {
    if (error instanceof CleanError) {
      return Response.json({ error: error.message }, { status: error.status, headers });
    }
    console.error("Could not create machine", error);
    return Response.json({ error: "Could not create the machine." }, { status: 500, headers });
  }
}
