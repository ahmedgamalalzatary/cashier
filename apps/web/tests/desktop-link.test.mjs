import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { within } from "@testing-library/react";

it("sends the typed link code to the shell, allows retry and shows the linked branch", async () => {
  const invoke = vi.fn().mockRejectedValueOnce("Expired").mockResolvedValue("Cairo");
  const page = new JSDOM(readFileSync(new URL("../public/link.html", import.meta.url), "utf8"), {
    runScripts: "dangerously",
    beforeParse(window) {
      window.__TAURI__ = { core: { invoke } };
    },
  });
  try {
    const document = page.window.document;
    const user = userEvent.setup({ document });
    const screen = within(document.body);
    const input = screen.getByRole("textbox", { name: "كود الربط" });
    const submit = screen.getByRole("button", { name: "ربط الجهاز" });
    await user.type(input, " EXPIRED ");
    await user.click(submit);
    expect(screen.getByRole("status").textContent).toContain("Expired");
    await user.clear(input);
    await user.type(input, " ABCD2345 ");
    await user.click(submit);
    expect(invoke.mock.calls).toEqual([
      ["link_device", { code: "EXPIRED", moveBranch: false }],
      ["link_device", { code: "ABCD2345", moveBranch: false }],
    ]);
    expect(screen.getByRole("status").textContent).toContain("Cairo");
    expect(submit.disabled).toBe(true);
  } finally {
    page.window.close();
  }
});
