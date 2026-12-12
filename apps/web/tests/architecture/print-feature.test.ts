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
});
