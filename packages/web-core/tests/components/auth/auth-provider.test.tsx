import { act, renderHook, waitFor } from "@testing-library/react";
import { testId } from "@cashier/shared/test-support";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AuthProvider,
  useAuth,
} from "../../../src/components/auth/auth-provider";
import { SESSION_KEY } from "../../../src/lib/auth";

const calls = vi.hoisted(() => ({
  replace: vi.fn(),
  logout: vi.fn(),
  currentUser: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ replace: calls.replace }),
}));
vi.mock("../../../src/services/auth-service", () => ({
  login: vi.fn(),
  logout: calls.logout,
  currentUser: calls.currentUser,
}));

const admin = (id: string, name = "Super") => ({
  id,
  name,
  role: "admin" as const,
  branchId: null,
  isSuperAdmin: true,
});
const expiry = () => Math.floor(Date.now() / 1000) + 3600;

function seed(user: ReturnType<typeof admin>) {
  window.localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({ user, exp: expiry() }),
  );
}
function readStored() {
  return JSON.parse(window.localStorage.getItem(SESSION_KEY) ?? "null") as {
    user: { id: string; name: string };
  } | null;
}
function renderProvider() {
  return renderHook(() => useAuth(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <AuthProvider>{children}</AuthProvider>
    ),
  });
}

const settle = async () => {
  for (let turn = 0; turn < 4; turn++) await Promise.resolve();
};

describe("auth provider logout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    calls.currentUser.mockResolvedValue(admin(testId(1)));
  });

  it("returns a promise so callers can wait for logout to finish", async () => {
    seed(admin(testId(1)));
    calls.logout.mockResolvedValue({ ok: true });
    const { result } = renderProvider();
    await waitFor(() => expect(result.current.user).not.toBeNull());

    let pending!: Promise<void>;
    act(() => {
      pending = result.current.logout();
    });

    expect(pending).toBeInstanceOf(Promise);
    await act(async () => {
      await pending;
    });
  });

  it("waits for the server logout before clearing the session or navigating", async () => {
    seed(admin(testId(1)));
    let release!: (value: { ok: boolean }) => void;
    calls.logout.mockReturnValue(
      new Promise<{ ok: boolean }>((resolve) => {
        release = resolve;
      }),
    );
    const { result } = renderProvider();
    await waitFor(() => expect(result.current.user).not.toBeNull());
    calls.replace.mockClear();

    let pending!: Promise<void>;
    act(() => {
      pending = result.current.logout();
    });
    // While the server request is still in flight, nothing local may change.
    expect(readStored()).not.toBeNull();
    expect(calls.replace).not.toHaveBeenCalled();

    await act(async () => {
      release({ ok: true });
      await pending;
    });

    expect(calls.logout).toHaveBeenCalledOnce();
    expect(window.localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(calls.replace).toHaveBeenCalledWith("/login");
  });
});

describe("auth provider session refresh", () => {
  const freshUser = admin(testId(1), "Fresh");

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    seed(admin(testId(1), "Old"));
    calls.currentUser.mockResolvedValue(freshUser);
  });

  it("replaces the stored user with the server's current user on load", async () => {
    renderProvider();

    await waitFor(() => expect(readStored()?.user.name).toBe("Fresh"));
  });

  it("does not rewrite the stored user when the session is no longer valid", async () => {
    calls.currentUser.mockRejectedValue(new Error("انتهت الجلسة"));
    renderProvider();

    await settle();
    expect(readStored()?.user.name).toBe("Old");
  });

  it("discards a late response that belongs to a replaced session", async () => {
    // the mount-time request is in flight when the user logs out and someone
    // else logs in, so the stored session no longer holds this user
    calls.currentUser.mockImplementation(async () => {
      seed(admin(testId(2), "Other"));
      return freshUser;
    });

    renderProvider();
    await settle();

    expect(readStored()?.user.id).toBe(testId(2));
    expect(readStored()?.user.name).toBe("Other");
  });

  it("discards the response when the session was cleared while in flight", async () => {
    calls.currentUser.mockImplementation(async () => {
      window.localStorage.removeItem(SESSION_KEY);
      return freshUser;
    });

    renderProvider();
    await settle();

    expect(window.localStorage.getItem(SESSION_KEY)).toBeNull();
  });
});
