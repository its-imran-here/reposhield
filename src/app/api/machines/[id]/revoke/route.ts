import { isAdminGitHubId } from "@/lib/admin/access";
import { getPrisma } from "@/lib/db";
import { CleanError } from "@/lib/github/errors";
import { isSameOriginWrite } from "@/lib/github/request-origin";
import { getGitHubToken } from "@/lib/github/session";
import { revokeMachine } from "@/lib/machines/machines";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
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
    const { id } = await params;
    return Response.json({ machine: await revokeMachine(db, id) }, { headers });
  } catch (error) {
    if (error instanceof CleanError) {
      return Response.json({ error: error.message }, { status: error.status, headers });
    }
    console.error("Could not revoke machine", error);
    return Response.json({ error: "Could not revoke the machine." }, { status: 500, headers });
  }
}
