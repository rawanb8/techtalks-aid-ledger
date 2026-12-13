import { expect, test } from "@playwright/test";
import { corsHeaders } from "@supabase/supabase-js/cors";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import QRCode from "qrcode";

const roundId = "10000000-0000-4000-8000-000000000001";
const token = "20000000-0000-4000-8000-000000000001";
const pickupId = "50000000-0000-4000-8000-000000000001";
const time = "2026-12-13T10:00:00Z";
const videoFile = path.resolve("build/synthetic-pickup-camera.y4m");

test.skip(
  !process.env.AIDLEDGER_REGISTRATION_UI_TEST,
  "Requires the loopback registration fixture.",
);
test.use({
  permissions: ["camera"],
  launchOptions: {
    args: ["--use-fake-device-for-media-stream", "--use-file-for-fake-video-capture=" + videoFile],
  },
});

test.beforeAll(() => {
  const modules = QRCode.create("aidledger:v1:" + token).modules;
  const side = 320;
  const luma = Buffer.alloc(side * side, 235);
  const scale = 5;
  const offset = Math.floor((side - modules.size * scale) / 2);
  for (let row = 0; row < modules.size; row++) {
    for (let col = 0; col < modules.size; col++) {
      if (!modules.get(row, col)) continue;
      for (let line = 0; line < scale; line++) {
        const start = (offset + row * scale + line) * side + offset + col * scale;
        luma.fill(16, start, start + scale);
      }
    }
  }
  mkdirSync(path.dirname(videoFile), { recursive: true });
  writeFileSync(
    videoFile,
    Buffer.concat([
      Buffer.from("YUV4MPEG2 W320 H320 F8:1 Ip A1:1 C420jpeg\nFRAME\n"),
      luma,
      Buffer.alloc((side * side) / 2, 128),
    ]),
  );
});

test.beforeEach(async ({ page }, info) => {
  page.on("console", (message) => {
    if (message.text().startsWith("Synthetic camera failure:")) console.error(message.text());
  });
  await page.addInitScript(() => {
    const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (...args) => {
      try {
        return await getMedia(...args);
      } catch (error) {
        console.error("Synthetic camera failure:", String(error));
        throw error;
      }
    };
  });
  const response = await page.request.post(
    "http://127.0.0.1:54329/auth/v1/token?role=" + info.project.name,
  );
  const session = await response.json();
  await page.context().addCookies([
    {
      name: "sb-127-auth-token",
      value: "base64-" + Buffer.from(JSON.stringify(session)).toString("base64url"),
      url: "http://localhost:3100",
      sameSite: "Lax",
    },
  ]);
  await page.route("**/rest/v1/distribution_rounds?**", (route) =>
    route.fulfill({
      headers: {
        ...corsHeaders,
        "Content-Range": "0-0/1",
        "Access-Control-Expose-Headers": "Content-Range",
      },
      json: [
        {
          id: roundId,
          name: "Synthetic active round",
          status: "active",
          distribution_date: "2026-12-13",
        },
      ],
    }),
  );
});

for (const scenario of ["first and repeated", "lost response"] as const) {
  test("camera workflow: " + scenario, async ({ page }, info) => {
    await page.addInitScript(() => {
      const getMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      const tracks: MediaStreamTrack[] = [];
      Object.defineProperty(window, "pickupTestTracks", { value: tracks });
      navigator.mediaDevices.getUserMedia = async (...args) => {
        const stream = await getMedia(...args);
        tracks.push(...stream.getTracks());
        return stream;
      };
    });
    let checks = 0;
    let confirms = 0;
    let lookups = 0;
    const eligible = {
      success: true,
      data: {
        status: "eligible",
        round_id: roundId,
        household: { family_name: "Synthetic Cedar", area: "North" },
      },
    };
    await page.route("**/functions/v1/verify-pickup", async (route) => {
      if (route.request().method() === "OPTIONS")
        return route.fulfill({ status: 204, headers: corsHeaders });
      const input = route.request().postDataJSON();
      expect(input).toEqual({ qr_token: token, round_id: roundId, confirm: expect.any(Boolean) });
      expect(route.request().headers().authorization).toMatch(/^Bearer /);
      if (!input.confirm) {
        checks++;
        if (confirms)
          return route.fulfill({
            status: 409,
            headers: corsHeaders,
            json: {
              success: false,
              error: {
                code: "ALREADY_COLLECTED",
                message: "Already collected.",
                details: { picked_up_at: time },
              },
            },
          });
        return route.fulfill({ status: 200, headers: corsHeaders, json: eligible });
      }
      confirms++;
      if (scenario === "lost response") return route.abort("connectionfailed");
      return route.fulfill({
        status: 201,
        headers: corsHeaders,
        json: {
          success: true,
          data: { status: "completed", pickup_id: pickupId, picked_up_at: time },
        },
      });
    });
    await page.route("**/functions/v1/pickup-status", (route) => {
      if (route.request().method() === "OPTIONS")
        return route.fulfill({ status: 204, headers: corsHeaders });
      lookups++;
      expect(route.request().postDataJSON()).toEqual({ qr_token: token, round_id: roundId });
      return route.fulfill({
        status: 200,
        headers: corsHeaders,
        json: {
          success: true,
          data: { status: "completed", picked_up_at: time },
        },
      });
    });

    await page.setViewportSize(
      info.project.name === "volunteer"
        ? { width: 390, height: 844 }
        : { width: 1440, height: 1000 },
    );
    await page.goto("/verify");
    await expect(page.getByLabel("Active distribution round")).toHaveValue(roundId);
    await page.getByRole("button", { name: "Start scanner" }).click();
    await expect(page.getByRole("heading", { name: "Review eligible assignment" })).toBeFocused();
    await expect(page.getByText("Synthetic Cedar")).toBeVisible();
    expect(checks).toBe(1);
    expect(confirms).toBe(0);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const tracks =
            (window as Window & { pickupTestTracks?: MediaStreamTrack[] }).pickupTestTracks ?? [];
          return tracks.length > 0 && tracks.every((track) => track.readyState === "ended");
        }),
      )
      .toBe(true);
    await page.getByRole("button", { name: "Confirm pickup" }).click();
    if (scenario === "first and repeated") {
      await expect(page.getByText("Pickup recorded", { exact: true })).toBeVisible();
      await page.screenshot({
        path: "build/pickup-receipt-" + info.project.name + ".png",
        fullPage: true,
      });
      await page.getByRole("button", { name: "Scan next household" }).click();
      await page.getByRole("button", { name: "Start scanner" }).click();
      await expect(
        page.getByText("Aid already collected for this round", { exact: true }),
      ).toBeVisible();
      expect(checks).toBe(2);
    } else {
      await expect(page.getByText("Pickup outcome unknown", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Confirm pickup" })).toHaveCount(0);
      await page.getByRole("button", { name: "Check pickup status" }).click();
      await expect(page.getByText("Pickup already recorded", { exact: true })).toBeVisible();
      expect(lookups).toBe(1);
    }
    expect(confirms).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
      page.viewportSize()?.width,
    );
  });
}

test("permission denial can be closed without making a pickup request", async ({ page }) => {
  let requests = 0;
  await page.route("**/functions/v1/verify-pickup", () => {
    requests++;
  });
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("Permission denied", "NotAllowedError");
    };
  });
  await page.goto("/verify");
  await page.getByRole("button", { name: "Start scanner" }).click();
  await expect(page.getByText(/Camera permission denied/)).toBeVisible();
  await page.getByRole("button", { name: "Close camera" }).click();
  await expect(page.getByRole("button", { name: "Start scanner" })).toBeEnabled();
  expect(requests).toBe(0);
});

test("rejected checks show safe guidance and never offer confirmation", async ({ page }, info) => {
  const cases: readonly (readonly [number, string, string])[] = [
    [400, "INVALID_INPUT", "Scan a valid AidLedger code and select an active round."],
    info.project.name === "coordinator"
      ? [409, "NOT_ASSIGNED", "Household is not assigned to this round."]
      : [404, "NOT_FOUND", "Code or round unavailable. Check the selected round and scan again."],
    [409, "INELIGIBLE", "Household is not eligible for this pickup. Ask a coordinator."],
    info.project.name === "coordinator"
      ? [409, "ROUND_INACTIVE", "Select an active round."]
      : [404, "NOT_FOUND", "Code or round unavailable. Check the selected round and scan again."],
    [403, "FORBIDDEN", "Your account cannot verify this pickup."],
  ] as const;
  let checked = 0;
  await page.route("**/functions/v1/verify-pickup", (route) => {
    if (route.request().method() === "OPTIONS")
      return route.fulfill({ status: 204, headers: corsHeaders });
    expect(route.request().postDataJSON()).toEqual({
      qr_token: token,
      round_id: roundId,
      confirm: false,
    });
    const [status, code] = cases[checked++];
    return route.fulfill({
      status,
      headers: corsHeaders,
      json: {
        success: false,
        error: { code, message: "Synthetic internal detail" },
      },
    });
  });
  await page.goto("/verify");
  for (const [, , message] of cases) {
    await page.getByRole("button", { name: "Start scanner" }).click();
    await expect(page.getByRole("alert").getByText(message, { exact: true })).toBeVisible();
    await expect(page.getByText("Synthetic internal detail")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Confirm pickup" })).toHaveCount(0);
  }
  expect(checked).toBe(cases.length);
});
