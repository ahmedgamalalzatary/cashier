import {
  render,
  type RenderOptions,
  type RenderResult,
} from "@testing-library/react";
import type { ReactElement } from "react";
import type { AuthUser } from "@cashier/shared";
import { testId } from "@cashier/shared/test-support";
import { AuthProvider } from "../../src/components/auth/auth-provider";
import { BranchProvider } from "../../src/components/branches/branch-provider";
import { SESSION_KEY } from "../../src/lib/auth";

export const testAdmin: AuthUser = {
  id: testId(1),
  name: "مدير",
  role: "admin",
  branchId: null,
  isSuperAdmin: true,
};

export const testCashier: AuthUser = {
  id: testId(2),
  name: "كاشير",
  role: "cashier",
  branchId: testId(3),
  isSuperAdmin: false,
};

/** Signs the shell in without touching storage, the API, or the router. */
export function seedSession(user: AuthUser = testAdmin) {
  window.localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({ user, exp: Math.floor(Date.now() / 1000) + 3600 }),
  );
  return user;
}

/**
 * Renders a screen the way the app mounts it: inside the auth and branch
 * providers, signed in as `user`. Network edges are mocked per test; React
 * never is.
 */
export function renderWithProviders(
  ui: ReactElement,
  { user = testAdmin, ...options }: RenderOptions & { user?: AuthUser } = {},
): RenderResult {
  seedSession(user);
  return render(
    <AuthProvider>
      <BranchProvider>{ui}</BranchProvider>
    </AuthProvider>,
    options,
  );
}
