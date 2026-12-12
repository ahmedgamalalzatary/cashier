import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// The router the auth and branch providers navigate with. Rendering a screen
// inside the providers should not need a Next.js app around it.
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({
    replace: vi.fn(),
    push: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

// Vitest runs without globals, so Testing Library cannot register its own
// cleanup hook.
afterEach(() => cleanup());
