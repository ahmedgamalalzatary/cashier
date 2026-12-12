import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  renderWithProviders,
  seedSession,
  testAdmin,
} from "@cashier/web-core/test-support";
import {
  BackupCard,
  BackupCardView,
} from "../../../src/components/layout/backup-card";

const service = vi.hoisted(() => ({
  readBackupStatus: vi.fn(),
  uploadNow: vi.fn(),
  resendEverything: vi.fn(),
}));

vi.mock("@/services/backup-service", () => ({
  DATA_CHANGED_EVENT: "cashier:data-changed",
  readBackupStatus: service.readBackupStatus,
  uploadNow: service.uploadNow,
  resendEverything: service.resendEverything,
}));

// The auth and branch providers request these as they mount; the bar only
// needs the shell to render.
vi.mock("@cashier/web-core/services/auth-service", () => ({
  login: vi.fn(),
  logout: vi.fn(async () => undefined),
  currentUser: vi.fn(async () => {
    throw new Error("currentUser is not stubbed");
  }),
}));
vi.mock("@cashier/web-core/services/branches-service", () => ({
  listBranches: vi.fn(async () => []),
}));

const status = {
  lastSuccessAt: "2026-10-09T10:00:00.000Z",
  lastAttemptAt: null as string | null,
  lastError: null as string | null,
  pending: 0,
};

function view(overrides: Partial<Parameters<typeof BackupCardView>[0]> = {}) {
  return {
    status,
    uploading: false,
    onUploadNow: vi.fn(),
    ...overrides,
  };
}

describe("backup card", () => {
  it("says when the last backup succeeded", () => {
    render(<BackupCardView {...view()} />);
    expect(
      screen.getByText(/تم آخر رفع للنسخة الاحتياطية/),
    ).toBeInTheDocument();
  });

  it("says so plainly when no backup has succeeded yet", () => {
    render(
      <BackupCardView
        {...view({ status: { ...status, lastSuccessAt: null } })}
      />,
    );
    expect(
      screen.getByText("لم يتم رفع نسخة احتياطية بعد"),
    ).toBeInTheDocument();
  });

  it("shows how much is still waiting", () => {
    render(
      <BackupCardView {...view({ status: { ...status, pending: 12 } })} />,
    );
    expect(screen.getByText("12 تغيير بانتظار الرفع")).toBeInTheDocument();
  });

  it("shows the last automatic check time in addition to the last upload", () => {
    render(
      <BackupCardView
        {...view({
          status: { ...status, lastAttemptAt: "2026-10-09T11:30:00.000Z" },
        })}
      />,
    );
    expect(screen.getByText(/^آخر فحص تلقائي /)).toBeInTheDocument();
    expect(screen.queryByText("آخر فحص تلقائي لم يُسجَّل بعد")).toBeNull();
  });

  it("handles a missing last automatic check without crashing", () => {
    render(<BackupCardView {...view()} />);
    expect(
      screen.getByText("آخر فحص تلقائي لم يُسجَّل بعد"),
    ).toBeInTheDocument();
  });

  it("starts an upload on request", async () => {
    const user = userEvent.setup();
    const onUploadNow = vi.fn();
    render(<BackupCardView {...view({ onUploadNow })} />);

    await user.click(screen.getByRole("button", { name: /رفع الآن/ }));
    expect(onUploadNow).toHaveBeenCalledOnce();
  });

  it("cannot be pressed again while an upload is running", async () => {
    const user = userEvent.setup();
    const onUploadNow = vi.fn();
    render(<BackupCardView {...view({ uploading: true, onUploadNow })} />);

    const button = screen.getByRole("button", { name: /جارٍ الرفع/ });
    expect(button).toBeDisabled();
    await user.click(button);
    expect(onUploadNow).not.toHaveBeenCalled();
  });

  it("reports a failed backup without hiding the button", () => {
    render(
      <BackupCardView
        {...view({
          status: { ...status, lastError: "تعذر الاتصال بالموقع" },
        })}
      />,
    );
    expect(screen.getByText("تعذر الاتصال بالموقع")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /رفع الآن/ })).toBeEnabled();
  });

  it("asks for confirmation before queueing everything again", async () => {
    const user = userEvent.setup();
    const onResendAll = vi.fn();
    render(<BackupCardView {...view({ onResendAll, confirm: () => false })} />);

    await user.click(
      screen.getByRole("button", { name: "إعادة الإرسال بالكامل" }),
    );
    expect(onResendAll).not.toHaveBeenCalled();
  });

  it("queues everything again once the admin agrees", async () => {
    const user = userEvent.setup();
    const onResendAll = vi.fn();
    render(<BackupCardView {...view({ onResendAll, confirm: () => true })} />);

    await user.click(
      screen.getByRole("button", { name: "إعادة الإرسال بالكامل" }),
    );
    expect(onResendAll).toHaveBeenCalledOnce();
  });

  it("locks both actions while one is running", () => {
    render(
      <BackupCardView {...view({ uploading: true, onResendAll: vi.fn() })} />,
    );
    for (const button of screen.getAllByRole("button")) {
      expect(button).toBeDisabled();
    }
  });

  it("is hidden when the caller does not offer it", () => {
    render(<BackupCardView {...view()} />);
    expect(
      screen.queryByRole("button", { name: "إعادة الإرسال بالكامل" }),
    ).toBeNull();
  });
});

function enterDesktop() {
  (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ =
    {};
}

describe("backup bar", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    seedSession(testAdmin);
    service.readBackupStatus.mockResolvedValue(status);
    service.uploadNow.mockResolvedValue({ uploaded: 1, pending: 0 });
    service.resendEverything.mockResolvedValue({
      uploaded: 1,
      pending: 0,
      queued: 1,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (window as Window & { __TAURI_INTERNALS__?: unknown })
      .__TAURI_INTERNALS__;
  });

  it("renders nothing and asks nothing outside the desktop shell", async () => {
    const { container } = renderWithProviders(<BackupCard />);

    await waitFor(() => expect(container).toBeEmptyDOMElement());
    expect(service.readBackupStatus).not.toHaveBeenCalled();
  });

  it("shows the bar inside the desktop shell", async () => {
    enterDesktop();
    renderWithProviders(<BackupCard />);

    expect(
      await screen.findByText("لا توجد تغييرات بانتظار الرفع"),
    ).toBeInTheDocument();
    expect(service.readBackupStatus).toHaveBeenCalledOnce();
  });

  it("refreshes on a save, on focus, and every 15 seconds until it unmounts", async () => {
    enterDesktop();
    vi.useFakeTimers();
    // The bar needs no provider; rendering it alone keeps its timers isolated.
    const { unmount } = render(<BackupCard />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(service.readBackupStatus).toHaveBeenCalledTimes(1);

    await act(async () => {
      window.dispatchEvent(new Event("cashier:data-changed"));
    });
    expect(service.readBackupStatus).toHaveBeenCalledTimes(2);

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(service.readBackupStatus).toHaveBeenCalledTimes(3);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(service.readBackupStatus).toHaveBeenCalledTimes(4);

    unmount();
    await act(async () => {
      window.dispatchEvent(new Event("cashier:data-changed"));
      window.dispatchEvent(new Event("focus"));
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(service.readBackupStatus).toHaveBeenCalledTimes(4);
  });

  it("reports a first-load failure and retries when asked", async () => {
    enterDesktop();
    const user = userEvent.setup();
    service.readBackupStatus
      .mockRejectedValueOnce(new Error("تعذر قراءة حالة الرفع"))
      .mockResolvedValue(status);

    renderWithProviders(<BackupCard />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "تعذر قراءة حالة الرفع",
    );
    await user.click(screen.getByRole("button", { name: "إعادة المحاولة" }));
    expect(
      await screen.findByText("لا توجد تغييرات بانتظار الرفع"),
    ).toBeInTheDocument();
  });

  it("uploads now and then reloads the status", async () => {
    enterDesktop();
    const user = userEvent.setup();
    renderWithProviders(<BackupCard />);

    await user.click(await screen.findByRole("button", { name: /رفع الآن/ }));

    await waitFor(() => expect(service.uploadNow).toHaveBeenCalledOnce());
    expect(service.readBackupStatus).toHaveBeenCalledTimes(2);
  });

  it("queues every row again from the bar", async () => {
    enterDesktop();
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderWithProviders(<BackupCard />);

    await user.click(
      await screen.findByRole("button", { name: "إعادة الإرسال بالكامل" }),
    );

    await waitFor(() =>
      expect(service.resendEverything).toHaveBeenCalledOnce(),
    );
    expect(service.readBackupStatus).toHaveBeenCalledTimes(2);
  });

  it("shows an upload failure in the bar without losing the button", async () => {
    enterDesktop();
    const user = userEvent.setup();
    service.uploadNow.mockRejectedValueOnce(new Error("الموقع غير متاح"));
    renderWithProviders(<BackupCard />);

    await user.click(await screen.findByRole("button", { name: /رفع الآن/ }));

    expect(await screen.findByText("الموقع غير متاح")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /رفع الآن/ })).toBeEnabled();
  });
});
