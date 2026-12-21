import createClient from "openapi-fetch";
import type { components, paths } from "@/lib/api.generated";
import {
  isAbortError,
  readStaffRestaurant,
  readStaffRestaurants,
  RequestError,
  type StaffRestaurantDetail,
  type StaffRestaurantQueueItem,
} from "@/components/dashboard/api";

export type DraftFieldName =
  | "slug"
  | "name_en"
  | "name_ar"
  | "description_en"
  | "description_ar"
  | "email"
  | "phone";

export type DraftProfileValues = {
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  email: string;
  phone: string;
};

export type DraftFieldErrors = Partial<Record<DraftFieldName, string>>;

export type DraftErrorBody = {
  error: string;
  message?: string;
  field_errors?: DraftFieldErrors;
};

export type DraftCreateBody = components["schemas"]["StaffRestaurantDraftCreateRequest"];
export type DraftSaveBody = components["schemas"]["StaffRestaurantDraftSaveRequest"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

export class DraftApiError extends RequestError {
  readonly serverMessage?: string;
  readonly fieldErrors: DraftFieldErrors;
  readonly uncertain: boolean;

  constructor(
    status: number,
    code: string,
    options: {
      message?: string;
      fieldErrors?: DraftFieldErrors;
      uncertain?: boolean;
      details?: unknown;
    } = {},
  ) {
    super(status, code, options.details as Record<string, unknown> | undefined);
    this.serverMessage = options.message;
    this.fieldErrors = options.fieldErrors ?? {};
    this.uncertain = Boolean(options.uncertain);
  }
}

export { isAbortError, readStaffRestaurant, RequestError };

function parseErrorBody(body: unknown): DraftErrorBody {
  if (!body || typeof body !== "object") {
    return { error: "failed" };
  }
  const record = body as Record<string, unknown>;
  const code = typeof record.error === "string" ? record.error : "failed";
  const message = typeof record.message === "string" ? record.message : undefined;
  const fieldErrors: DraftFieldErrors = {};
  if (record.field_errors && typeof record.field_errors === "object") {
    for (const [key, value] of Object.entries(record.field_errors as Record<string, unknown>)) {
      if (typeof value === "string" && value.trim()) {
        fieldErrors[key as DraftFieldName] = value;
      }
    }
  }
  return { error: code, message, field_errors: fieldErrors };
}

async function fetchCsrfToken(signal?: AbortSignal): Promise<string> {
  let response: Response;
  try {
    response = await fetch("/api/v1/auth/csrf", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal,
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new DraftApiError(0, "csrf_unavailable", { uncertain: true });
  }
  if (!response.ok) {
    throw new DraftApiError(response.status, "csrf_failed", {
      uncertain: response.status >= 500,
    });
  }
  const payload = (await response.json().catch(() => null)) as { csrfToken?: unknown } | null;
  if (!payload || typeof payload.csrfToken !== "string" || !payload.csrfToken) {
    throw new DraftApiError(500, "csrf_failed", { uncertain: true });
  }
  return payload.csrfToken;
}

export async function createRestaurantDraft(
  body: DraftCreateBody,
  userId: number,
  signal?: AbortSignal,
): Promise<StaffRestaurantDetail> {
  const csrfToken = await fetchCsrfToken(signal);
  try {
    const { data, error, response } = await client.POST("/staff/restaurants/drafts", {
      params: {
        header: {
          "X-Identity-ID": userId,
          "X-CSRFToken": csrfToken,
        },
      },
      body,
      signal,
    });
    if (!response.ok) {
      const parsed = parseErrorBody(error);
      throw new DraftApiError(response.status, parsed.error, {
        message: parsed.message,
        fieldErrors: parsed.field_errors,
        uncertain: response.status >= 500,
        details: error,
      });
    }
    if (!data) {
      throw new DraftApiError(response.status, "unexpected_response", { uncertain: true });
    }
    return data;
  } catch (error) {
    if (error instanceof DraftApiError || isAbortError(error)) throw error;
    throw new DraftApiError(0, "network_error", { uncertain: true });
  }
}

export async function saveRestaurantDraft(
  body: DraftSaveBody,
  userId: number,
  signal?: AbortSignal,
): Promise<StaffRestaurantDetail> {
  const csrfToken = await fetchCsrfToken(signal);
  try {
    const { data, error, response } = await client.POST("/staff/restaurants/drafts/save", {
      params: {
        header: {
          "X-Identity-ID": userId,
          "X-CSRFToken": csrfToken,
        },
      },
      body,
      signal,
    });
    if (!response.ok) {
      const parsed = parseErrorBody(error);
      throw new DraftApiError(response.status, parsed.error, {
        message: parsed.message,
        fieldErrors: parsed.field_errors,
        uncertain: response.status >= 500,
        details: error,
      });
    }
    if (!data) {
      throw new DraftApiError(response.status, "unexpected_response", { uncertain: true });
    }
    return data;
  } catch (error) {
    if (error instanceof DraftApiError || isAbortError(error)) throw error;
    throw new DraftApiError(0, "network_error", { uncertain: true });
  }
}

export async function recheckDraftBySlug(
  slug: string,
  userId: number,
  signal?: AbortSignal,
): Promise<StaffRestaurantQueueItem | null> {
  const normalized = slug.trim();
  const queue = await readStaffRestaurants(
    { state: "draft", page: "1", page_size: "50" },
    userId,
    signal,
  );
  return queue.items.find(item => item.slug === normalized) ?? null;
}
