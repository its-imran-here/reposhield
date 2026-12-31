import { isAdminGitHubId } from "@/lib/admin/access";
import { getPrisma } from "@/lib/db";
import { getGitHubToken } from "@/lib/github/session";
import { listCliEvents } from "@/lib/machines/machines";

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
    const params = new URL(req.url).searchParams;
    return Response.json(
      await listCliEvents(db, {
        type: params.get("type"),
        page: Number(params.get("page") ?? 1),
        pageSize: Number(params.get("pageSize") ?? 25),
      }),
      { headers },
    );
  } catch (error) {
    console.error("Could not list CLI events", error);
    return Response.json({ error: "CLI events are unavailable." }, { status: 503, headers });
  }
}
