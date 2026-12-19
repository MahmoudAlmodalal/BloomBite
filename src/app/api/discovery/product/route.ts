import { type NextRequest } from "next/server";
import { getProduct, uuid } from "@/lib/catalog";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const restaurantId = params.get("restaurant_id") ?? "";
  const itemId = params.get("item_id") ?? "";
  if (!uuid(restaurantId) || !uuid(itemId)) {
    return Response.json({ error: "invalid_product" }, { status: 400, headers });
  }
  const result = await getProduct(restaurantId, itemId);
  if (result.status === "missing") {
    return Response.json({ error: "product_not_found" }, { status: 404, headers });
  }
  if (result.status !== "ok") {
    return Response.json({ error: "product_unavailable" }, { status: 503, headers });
  }
  return Response.json({ product: result.data }, { headers });
}
