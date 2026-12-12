import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// the entry form is shared by the waste page and the POS pop-up
const form = readFileSync(
  new URL("../../src/components/waste/waste-entry-form.tsx", import.meta.url),
  "utf8",
);

describe("waste submission flow", () => {
  it("reuses a draft-scoped request id across retries", () => {
    expect(form).toContain(
      "const [clientRequestId, setClientRequestId] = useState(() =>",
    );
    expect(form).toMatch(/createWaste\(\{[\s\S]{0,100}?clientRequestId,/);
    expect(form).not.toMatch(
      /createWaste\(\{[\s\S]{0,100}?clientRequestId:\s*crypto\.randomUUID\(\)/,
    );
    expect(form.match(/disabled=\{saving\}/g)).toHaveLength(5);
  });
});
