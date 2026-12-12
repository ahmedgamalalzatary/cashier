import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (relative: string) =>
  fs.readFileSync(path.resolve(process.cwd(), relative), "utf8");

const sourceFiles = (directory: string): string[] =>
  fs
    .readdirSync(path.resolve(process.cwd(), directory), { withFileTypes: true })
    .flatMap((entry) => {
      const relative = `${directory}/${entry.name}`;
      if (entry.isDirectory()) return sourceFiles(relative);
      return /\.tsx?$/.test(entry.name) ? [relative] : [];
    });

describe("print wiring", () => {
  it("never opens the browser print window except through printDocument", () => {
    const callers = sourceFiles("src").filter((relative) =>
      read(relative).includes("window.print()"),
    );
    expect(callers).toEqual(["src/components/print/print-document.ts"]);
  });

  it("keeps a slip that a print window still reads until the print lifecycle ends", () => {
    // A browser may still be reading the page while its print window shows,
    // so that slip is removed on `afterprint`; a receipt the printer already
    // took is removed at once so the next one can follow.
    const hook = read("src/components/print/use-print-slip.ts");
    expect(hook).toContain('addEventListener("afterprint"');
    expect(hook).toContain("printDocument");
    expect(hook).toMatch(/===\s*"printed"/);
  });
});
