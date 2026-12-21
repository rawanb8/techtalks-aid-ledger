import "@testing-library/jest-dom/vitest";
import { beforeEach, vi } from "vitest";

export function mockMatchMedia(matches = true) {
  window.matchMedia = (query) => ({
    matches,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => true),
  });
}

beforeEach(() => {
  if (typeof window !== "undefined") mockMatchMedia();
});
