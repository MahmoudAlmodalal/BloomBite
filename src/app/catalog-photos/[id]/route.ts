import { uuid } from "@/lib/catalog";

export async function GET(_: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const origin = process.env.CATALOG_API_BASE_URL;
  if (!origin || !uuid(id)) return new Response(null, { status: 404 });

  // Only fetch the canonical public endpoint. Never forward cookies, arbitrary URLs or redirects.
  try {
    const response = await fetch(new URL("/api/v1/photos/" + id, origin), {
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
    });
    const type = response.headers.get("content-type");
    if (response.status !== 200 || !type || !["image/png", "image/jpeg", "image/webp"].includes(type)) {
      return new Response(null, { status: 404 });
    }
    return new Response(response.body, { headers: {
      "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
    } });
  } catch {
    return new Response(null, { status: 503 });
  }
}
