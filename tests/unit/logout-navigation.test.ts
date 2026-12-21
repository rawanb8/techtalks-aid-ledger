import { afterEach, expect, it, vi } from "vitest";
import { navigateAfterLogout } from "../../src/features/auth/logout-navigation";

afterEach(() => vi.unstubAllGlobals());

it("uses full navigation to the login page after sign-out", () => {
  const replace = vi.fn();
  vi.stubGlobal("window", { location: { replace } });
  navigateAfterLogout();
  expect(replace).toHaveBeenCalledExactlyOnceWith("/login");
});
