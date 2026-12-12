import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import CafeRedirectPage from "../../src/app/cafe/page";

const nav = vi.hoisted(() => ({ replace: vi.fn() }));
const items = vi.hoisted(() => ({ listItems: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace }),
  usePathname: () => "/cafe",
}));
vi.mock("@/services/items-service", () => ({ listItems: items.listItems }));

describe("cafe cashier access", () => {
  it("sends the cashier to the cafe stock view without loading the admin items list", () => {
    render(<CafeRedirectPage />);

    expect(nav.replace).toHaveBeenCalledWith("/inventory?warehouse=cafe");
    expect(items.listItems).not.toHaveBeenCalled();
    expect(screen.getByText("جارِ التحويل…")).toBeInTheDocument();
  });
});
