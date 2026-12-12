import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  UpdateBanner,
  UpdateBannerView,
} from "../../../src/components/layout/update-banner";

const desktop = vi.hoisted(() => ({
  pendingUpdate: vi.fn(),
  onUpdateAvailable: vi.fn(),
  installUpdate: vi.fn(),
}));

vi.mock("@/lib/desktop-update", () => ({
  pendingUpdate: desktop.pendingUpdate,
  onUpdateAvailable: desktop.onUpdateAvailable,
  installUpdate: desktop.installUpdate,
}));

describe("update banner", () => {
  it("stays hidden until an update is available", () => {
    const { container } = render(
      <UpdateBannerView
        version={null}
        installing={false}
        onInstall={vi.fn()}
      />,
    );

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("offers the new version and installs it on request", async () => {
    const user = userEvent.setup();
    const onInstall = vi.fn();
    render(
      <UpdateBannerView
        version="0.2.3"
        installing={false}
        onInstall={onInstall}
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent("0.2.3");
    await user.click(screen.getByRole("button", { name: /تحديث الآن/ }));
    expect(onInstall).toHaveBeenCalledOnce();
  });

  it("cannot be pressed twice while Cashier closes to install", async () => {
    const user = userEvent.setup();
    const onInstall = vi.fn();
    render(
      <UpdateBannerView version="0.2.3" installing onInstall={onInstall} />,
    );

    const button = screen.getByRole("button", {
      name: /جارٍ إغلاق كاشير للتحديث/,
    });
    expect(button).toBeDisabled();
    await user.click(button);
    expect(onInstall).not.toHaveBeenCalled();
  });
});

describe("update banner wiring", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    desktop.pendingUpdate.mockResolvedValue(null);
    desktop.onUpdateAvailable.mockReturnValue(() => undefined);
    desktop.installUpdate.mockResolvedValue(undefined);
  });

  it("shows the version the desktop shell found and installs it", async () => {
    const user = userEvent.setup();
    desktop.pendingUpdate.mockResolvedValue("0.2.3");
    render(<UpdateBanner />);

    expect(await screen.findByRole("status")).toHaveTextContent("0.2.3");
    await user.click(screen.getByRole("button", { name: /تحديث الآن/ }));
    expect(desktop.installUpdate).toHaveBeenCalledOnce();
  });

  it("offers the button again when the shell cannot close to update", async () => {
    const user = userEvent.setup();
    desktop.pendingUpdate.mockResolvedValue("0.2.3");
    desktop.installUpdate.mockRejectedValue(new Error("تعذر الإغلاق"));
    render(<UpdateBanner />);

    await user.click(await screen.findByRole("button", { name: /تحديث الآن/ }));

    expect(
      await screen.findByRole("button", { name: /تحديث الآن/ }),
    ).toBeEnabled();
  });
});
