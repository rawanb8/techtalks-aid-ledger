/// <reference lib="deno.ns" />
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function respond(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return respond({ success: false, error: "Method not allowed" }, 405);
  }

  try {
    // 1. Verify the authenticated Supabase user.
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.match(/^Bearer\s+(.+)$/i)?.[1];

    if (!token) {
      return respond({ success: false, error: "Authentication required" }, 401);
    }

    const { data: authData, error: authError } =
      await admin.auth.getUser(token);

    if (authError || !authData.user) {
      return respond({ success: false, error: "Invalid session" }, 401);
    }

    const userId = authData.user.id;

    // 2. Check the staff role.
    const { data: staff, error: staffError } = await admin
      .from("users")
      .select("role")
      .eq("id", userId)
      .maybeSingle();

    if (staffError) {
      console.error("Staff lookup failed:", staffError);
      return respond({ success: false, error: "Server error" }, 500);
    }

    if (!staff || !["volunteer", "coordinator"].includes(staff.role)) {
      return respond({ success: false, error: "Access denied" }, 403);
    }

    // 3. Read and validate the request.
    let body: unknown;

    try {
      body = await req.json();
    } catch {
      return respond({ success: false, error: "Invalid JSON body" }, 400);
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return respond({ success: false, error: "Invalid request body" }, 400);
    }

    const input = body as Record<string, unknown>;

    if (
      typeof input.family_name !== "string" ||
      typeof input.area !== "string" ||
      (input.phone != null && typeof input.phone !== "string")
    ) {
      return respond({ success: false, error: "Invalid field types" }, 400);
    }

    const familyName = input.family_name.trim().replace(/\s+/g, " ");
    const area = input.area.trim().replace(/\s+/g, " ");

    // Phone must be in normalized international format, e.g. +96170123456.
    const phone = input.phone == null || input.phone.trim() === ""
      ? null
      : input.phone.trim();

    if (familyName.length < 2 || familyName.length > 150) {
      return respond({
        success: false,
        error: "Family name must contain 2–150 characters",
      }, 400);
    }

    if (area.length === 0 || area.length > 100) {
      return respond({
        success: false,
        error: "Area must contain 1–100 characters",
      }, 400);
    }

    if (phone !== null && !/^\+[1-9]\d{1,14}$/.test(phone)) {
      return respond({
        success: false,
        error: "Phone must use international format",
      }, 400);
    }

    // 4. Perform the database writes atomically.
    // The SQL function must be installed first.
    const { data, error } = await admin.rpc(
      "register_beneficiary_atomic",
      {
        p_family_name: familyName,
        p_phone: phone,
        p_area: area,
        p_registered_by: userId,
      },
    );

    if (error) {
      console.error("Registration failed:", error);
      return respond({
        success: false,
        error: "Registration failed",
      }, 500);
    }

    // 5. Return the API-01 response.
    return respond({
      success: true,
      data,
    }, 201);

  } catch (error) {
    console.error("Unexpected error:", error);

    return respond({
      success: false,
      error: "Unexpected server error",
    }, 500);
  }
});
