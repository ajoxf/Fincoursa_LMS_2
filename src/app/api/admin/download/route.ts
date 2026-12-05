import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser, hasRole } from "@/lib/auth";
import { env } from "@/lib/env";

/**
 * Staff only: download one of our own stored images (e.g. a design's WhatsApp image) as a file, so it saves
 * instead of opening in a tab. Only files from this site's public storage are allowed.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!(hasRole(user, "admin") || hasRole(user, "support") || hasRole(user, "finance"))) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const url = req.nextUrl.searchParams.get("url") ?? "";
  const storage = `${env.supabaseUrl.replace(/\/$/, "")}/storage/v1/object/public/`;
  if (!url.startsWith(storage) || url.includes("..")) return NextResponse.json({ error: "not allowed" }, { status: 400 });
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) return NextResponse.json({ error: "not found" }, { status: 404 });
  const type = r.headers.get("content-type") ?? "application/octet-stream";
  const raw = (req.nextUrl.searchParams.get("name") ?? url.split("/").pop() ?? "image").split("?")[0];
  const name = raw.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 120) || "image";
  return new NextResponse(r.body, { headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" } });
}
