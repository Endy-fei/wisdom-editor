import { describe, expect, it } from "vitest";
import { downloadProgress } from "../../desktop/src/update/progress.ts";

describe("downloadProgress", () => {
  it("returns 0 when content length is unknown", () => {
    expect(downloadProgress(undefined, 10)).toBe(0);
    expect(downloadProgress(0, 10)).toBe(0);
  });

  it("returns the percent of bytes received", () => {
    expect(downloadProgress(200, 50)).toBe(25);
    expect(downloadProgress(100, 100)).toBe(100);
  });

  it("clamps values above 100", () => {
    expect(downloadProgress(100, 150)).toBe(100);
  });
});
