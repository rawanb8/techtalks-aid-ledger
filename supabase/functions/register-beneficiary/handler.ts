import {
  countFamilyNameCharacters,
  FAMILY_NAME_LIMIT,
  FAMILY_NAME_MIN,
  type BeneficiaryRegistrationData,
  type BeneficiaryRegistrationRequest,
  type BeneficiaryRegistrationResponse,
} from "../_shared/beneficiary-registration.ts";

import { readBoundedJsonBody } from "../_shared/distribution-http.ts";
import { retryAfterSeconds, type MutationRateLimit } from "../_shared/mutation-rate-limit.ts";
import { originPolicy } from "../_shared/origin-policy.ts";

export const REGISTRATION_BODY_LIMIT = 8 * 1024;

interface RegistrationRpcArgs {
  p_family_name: string;
  p_area: string;
  p_phone: string | null;
  p_registered_by: string;
  p_idempotency_key?: string;
}

interface RegistrationDependencies {
  /** AID-229: exact browser origins (ALLOWED_ORIGINS). Other origins get 403; none listed = no browser origin allowed. */
  allowedOrigins?: string[];
  verifyUser(token: string): Promise<{
    data: { user: { id: string } | null };
    error: { status?: number } | null;
  }>;
  findStaff(userId: string): PromiseLike<{ data: { role: string } | null; error: unknown }>;
  recover(args: {
    p_actor: string;
    p_idempotency_key: string;
  }): PromiseLike<{ data: unknown; error: unknown }>;
  cancel?(args: {
    p_actor: string;
    p_idempotency_key: string;
  }): PromiseLike<{ data: unknown; error: unknown }>;
  rateLimit?: MutationRateLimit;
  register(args: RegistrationRpcArgs): PromiseLike<{ data: unknown; error: unknown }>;
}

const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const normalizedPhonePattern = /^\+[1-9]\d{1,14}$/;
const ALLOWED_METHODS = "POST, GET, DELETE, OPTIONS";
const ALLOWED_HEADERS = "authorization, apikey, content-type, x-client-info, idempotency-key";
const responseHeaders = { "Cache-Control": "no-store" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
}

function validateRegistration(body: unknown): BeneficiaryRegistrationRequest | string {
  if (!isRecord(body)) return "Invalid request body";

  const { family_name, area, phone } = body;
  const familyName = typeof family_name === "string" ? family_name.trim() : "";
  const familyNameLength = countFamilyNameCharacters(familyName);
  if (familyNameLength < FAMILY_NAME_MIN || familyNameLength > FAMILY_NAME_LIMIT) {
    return "Family name must contain 2 to 150 non-whitespace characters";
  }

  const cleanArea = typeof area === "string" ? area.trim() : "";
  if (!cleanArea || Array.from(cleanArea).length > 100) {
    return "Area must contain 1 to 100 characters";
  }

  if (phone === undefined) return { family_name: familyName, area: cleanArea };

  const cleanPhone = typeof phone === "string" ? phone.trim() : "";
  if (!normalizedPhonePattern.test(cleanPhone))
    return "Phone must use normalized international format";

  return { family_name: familyName, area: cleanArea, phone: cleanPhone };
}

// The RPC returns the committed household and its initial review warnings together.
function parseRegistrationData(data: unknown): BeneficiaryRegistrationData | null {
  if (!isRecord(data)) return null;

  const { id, family_name, status, qr_token, possible_duplicates } = data;
  if (
    !isUuid(id) ||
    typeof family_name !== "string" ||
    status !== "active" ||
    !isUuid(qr_token) ||
    !Array.isArray(possible_duplicates)
  ) {
    return null;
  }

  const warnings: BeneficiaryRegistrationData["possible_duplicates"] = [];
  for (const match of possible_duplicates) {
    if (!isRecord(match) || !isUuid(match.beneficiary_id) || match.review_status !== "pending") {
      return null;
    }
    warnings.push({ beneficiary_id: match.beneficiary_id, review_status: match.review_status });
  }

  return { id, family_name, status, qr_token, possible_duplicates: warnings };
}

function respond(
  body:
    | BeneficiaryRegistrationResponse
    | { success: true; data: { status: "cancelled"; request_key: string } },
  status: number,
  extra: Record<string, string> = {},
) {
  return Response.json(body, { status, headers: { ...responseHeaders, ...extra } });
}

function failure(status: number, error: string, extra: Record<string, string> = {}) {
  return respond({ success: false, error }, status, extra);
}

function serverFailure(message: string) {
  console.error(message);
  return failure(500, "Registration failed");
}

export function createRegistrationHandler({
  allowedOrigins = [],
  verifyUser,
  findStaff,
  register,
  recover,
  cancel,
  rateLimit,
}: RegistrationDependencies) {
  // AID-229: the same origin rule as the other browser-facing functions, applied
  // to every response (including preflight and errors).
  return async (req: Request) => {
    const cors = originPolicy(req, allowedOrigins, ALLOWED_METHODS, ALLOWED_HEADERS);
    const response = cors.allowed
      ? await handle(req)
      : failure(403, "You do not have permission to perform this action.");
    for (const [name, value] of Object.entries(cors.headers)) response.headers.set(name, value);
    return response;
  };

  async function handle(req: Request): Promise<Response> {
    if (req.method === "OPTIONS")
      return new Response(null, { status: 204, headers: responseHeaders });
    if (!["POST", "GET", "DELETE"].includes(req.method)) return failure(405, "Method not allowed");

    const token = req.headers.get("Authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) return failure(401, "Authentication required");

    try {
      const { data: auth, error: authError } = await verifyUser(token);
      if (authError?.status === 0 || (authError?.status ?? 0) >= 500) {
        return serverFailure("Registration authentication service unavailable");
      }
      if (authError || !auth.user) return failure(401, "Invalid session");

      const userId = auth.user.id;
      const { data: staff, error: staffError } = await findStaff(userId);
      if (staffError) return serverFailure("Registration staff lookup failed");
      if (staff?.role !== "volunteer" && staff?.role !== "coordinator") {
        return failure(403, "Access denied");
      }

      const key = req.headers.get("Idempotency-Key")?.toLowerCase() ?? null;
      if (key !== null && !isUuid(key)) {
        return failure(400, "Valid Idempotency-Key UUID required");
      }

      if (req.method === "GET" || req.method === "DELETE") {
        if (!key) return failure(400, "Valid Idempotency-Key UUID required");
        if (req.method === "DELETE" && !cancel)
          return serverFailure("Registration cancellation unavailable");
        const operation = req.method === "DELETE" ? cancel! : recover;
        const { data, error } = await operation({
          p_actor: userId,
          p_idempotency_key: key,
        });
        if (error) {
          if (isRecord(error) && error.code === "AL403") return failure(403, "Access denied");
          return serverFailure("Registration recovery RPC failed");
        }
        if (data === null) return failure(404, "No committed receipt found; outcome unknown");
        if (
          isRecord(data) &&
          data.status === "cancelled" &&
          data.request_key === key &&
          Object.keys(data).length === 2
        ) {
          return respond({ success: true, data: { status: "cancelled", request_key: key } }, 200);
        }
        const registration = parseRegistrationData(data);
        if (!registration) return serverFailure("Registration recovery returned an invalid result");
        return respond({ success: true, data: registration }, 200);
      }

      if (rateLimit) {
        let limit: { allowed: boolean; retryAfter: number };
        try {
          limit = await rateLimit(userId);
        } catch {
          return serverFailure("Registration rate limiter unavailable");
        }
        if (!limit.allowed) {
          return failure(429, "Too many registrations. Wait a minute and try again.", {
            "Retry-After": retryAfterSeconds(limit.retryAfter),
          });
        }
      }

      const read = await readBoundedJsonBody(req, REGISTRATION_BODY_LIMIT);
      if (!read.valid) {
        return read.status === 413
          ? failure(413, "Request body too large")
          : failure(400, "Invalid JSON body");
      }

      const input = validateRegistration(read.body);
      if (typeof input === "string") return failure(400, input);

      const { data, error } = await register({
        p_family_name: input.family_name,
        p_area: input.area,
        p_phone: input.phone ?? null,
        p_registered_by: userId,
        ...(key ? { p_idempotency_key: key } : {}),
      });
      if (error) {
        if (isRecord(error)) {
          if (error.code === "AL400") return failure(400, "Invalid registration information");
          if (error.code === "AL403") return failure(403, "Access denied");
          if (error.code === "AL409")
            return failure(409, "Idempotency key reused with different input");
          if (error.code === "AL410")
            return failure(409, "Registration request cancelled. Start a new registration.");
        }
        return serverFailure("Registration RPC failed");
      }

      const registration = parseRegistrationData(data);
      if (!registration) return serverFailure("Registration RPC returned an invalid result");

      return respond(
        { success: true, data: registration },
        isRecord(data) && data.replayed === true ? 200 : 201,
      );
    } catch {
      return serverFailure("Unexpected registration error");
    }
  }
}
