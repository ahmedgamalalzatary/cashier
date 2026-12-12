import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LoginPage } from "../../../src/features/login-page";
import { AuthProvider } from "../../../src/components/auth/auth-provider";

const calls = vi.hoisted(() => ({
  login: vi.fn(async () => {
    throw new Error("login is not stubbed");
  }),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/login",
  useRouter: () => ({
    replace: vi.fn(),
    push: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
}));
vi.mock("../../../src/services/auth-service", () => ({
  login: calls.login,
  logout: vi.fn(async () => ({ ok: true })),
  currentUser: vi.fn(async () => {
    throw new Error("currentUser is not stubbed");
  }),
}));

function renderLogin(adminsOnly = false) {
  return render(
    <AuthProvider>
      <LoginPage adminsOnly={adminsOnly} />
    </AuthProvider>,
  );
}

afterEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe("login account choice", () => {
  it("offers both roles and selects cashier initially", () => {
    renderLogin();

    const role = screen.getByLabelText("نوع الحساب");
    expect(role).toHaveValue("cashier");
    expect(
      screen.getByRole("option", { name: "كاشير", selected: true }),
    ).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "مدير" })).toBeInTheDocument();
  });

  it.each(["admin", "cashier"] as const)(
    "submits the chosen %s role with the credentials",
    async (role) => {
      const user = userEvent.setup();
      renderLogin();

      await user.type(screen.getByLabelText("اسم المستخدم"), "ali");
      await user.type(screen.getByLabelText("كلمة المرور"), "secret123");
      await user.selectOptions(screen.getByLabelText("نوع الحساب"), role);
      await user.click(screen.getByRole("button", { name: "دخول" }));

      expect(calls.login).toHaveBeenCalledExactlyOnceWith(
        "ali",
        "secret123",
        role,
      );
    },
  );

  it("signs the online site in as an admin without asking for a role", async () => {
    const user = userEvent.setup();
    renderLogin(true);

    expect(screen.queryByLabelText("نوع الحساب")).toBeNull();
    await user.type(screen.getByLabelText("اسم المستخدم"), "ali");
    await user.type(screen.getByLabelText("كلمة المرور"), "secret123");
    await user.click(screen.getByRole("button", { name: "دخول" }));

    expect(calls.login).toHaveBeenCalledWith("ali", "secret123", "admin");
  });

  it("shows the server's refusal on the form", async () => {
    const user = userEvent.setup();
    calls.login.mockRejectedValueOnce(new Error("بيانات الدخول غير صحيحة"));
    renderLogin();

    await user.type(screen.getByLabelText("اسم المستخدم"), "ali");
    await user.type(screen.getByLabelText("كلمة المرور"), "wrong");
    await user.click(screen.getByRole("button", { name: "دخول" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "بيانات الدخول غير صحيحة",
    );
  });
});
