import { isAdminGitHubId } from "@/lib/admin/access";
import { getPrisma } from "@/lib/db";
import { analyzeWithEmu } from "@/lib/emu/analyze";
import { CleanError } from "@/lib/github/errors";
import { isSameOriginWrite } from "@/lib/github/request-origin";
import { getGitHubToken } from "@/lib/github/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };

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
  if (!db) return Response.json({ error: "Emu analysis needs a connected database." }, { status: 503, headers });
  try {
    return Response.json(await analyzeWithEmu(db), { headers });
  } catch (error) {
    if (error instanceof CleanError) {
      return Response.json({ error: error.message }, { status: error.status, headers });
    }
    console.error("Emu analysis failed", error);
    return Response.json({ error: "Emu analysis failed." }, { status: 500, headers });
  }
}
