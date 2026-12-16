// A single local demo receipt per variant. No order or payment leaves the browser.
type Receipt = { count: number; total: number };

type StoredReceipt = Receipt & { id: string };

const fallback = new Map<string, string>();
const keyFor = (scope: string) => `bloombite-demo-receipt-${scope}`;

export function recordDemoReceipt(scope: string, receipt: Receipt) {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const snapshot = JSON.stringify({ ...receipt, id });
  fallback.set(scope, snapshot);
  try { sessionStorage.setItem(keyFor(scope), snapshot); } catch { /* Optional for this preview. */ }
  return id;
}

export function readDemoReceiptSnapshot(scope: string) {
  if (fallback.has(scope)) return fallback.get(scope)!;
  try { return sessionStorage.getItem(keyFor(scope)) ?? ""; } catch { return ""; }
}

export function findDemoReceipt(snapshot: string, id: string | null): Receipt | undefined {
  if (!id || !snapshot) return;
  try {
    const data: Partial<StoredReceipt> | null = JSON.parse(snapshot);
    if (data?.id === id && typeof data.count === "number" && typeof data.total === "number" &&
      Number.isSafeInteger(data.count) && data.count > 0 && Number.isSafeInteger(data.total) && data.total > 0) {
      return { count: data.count, total: data.total };
    }
  } catch { /* Invalid or unavailable demo receipt. */ }
}
