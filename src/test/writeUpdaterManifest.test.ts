import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildManifest,
  normalizeVersion,
  writeManifestFile,
} from "../../scripts/write-updater-manifest.mjs";

const scriptPath = fileURLToPath(
  new URL("../../scripts/write-updater-manifest.mjs", import.meta.url)
);

describe("write-updater-manifest", () => {
  it("strips a leading v from the version", () => {
    expect(normalizeVersion("v1.0.10")).toBe("1.0.10");
    expect(normalizeVersion("1.0.10")).toBe("1.0.10");
  });

  it("builds a windows-x86_64 GitHub manifest with encoded spaces", () => {
    const manifest = buildManifest({
      version: "v1.0.10",
      exeFileName: "Wisdom Editor_1.0.10_x64-setup.exe",
      signature: "sig-body",
      repo: "Endy-fei/wisdom-editor",
      pubDate: "2026-09-07T01:00:00Z",
    });

    expect(manifest).toEqual({
      version: "1.0.10",
      notes: "",
      pub_date: "2026-09-07T01:00:00Z",
      platforms: {
        "windows-x86_64": {
          signature: "sig-body",
          url: "https://github.com/Endy-fei/wisdom-editor/releases/download/v1.0.10/Wisdom%20Editor_1.0.10_x64-setup.exe",
        },
      },
    });
  });

  it("writes latest.json next to the installer from the .sig file", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wisdom-updater-"));
    const exeName = "Wisdom Editor_1.0.10_x64-setup.exe";
    const exePath = path.join(dir, exeName);
    writeFileSync(exePath, "fake-installer");
    writeFileSync(`${exePath}.sig`, "unsigned-sig-text\n");

    const outPath = writeManifestFile({
      exePath,
      repo: "Endy-fei/wisdom-editor",
      version: "1.0.10",
      outDir: dir,
      now: new Date("2026-09-07T01:00:00.000Z"),
    });

    expect(outPath).toBe(path.join(dir, "latest.json"));
    const written = JSON.parse(readFileSync(outPath, "utf8"));
    expect(written.version).toBe("1.0.10");
    expect(written.notes).toBe("");
    expect(written.pub_date).toBe("2026-09-07T01:00:00.000Z");
    expect(written.platforms["windows-x86_64"].signature).toBe("unsigned-sig-text");
    expect(written.platforms["windows-x86_64"].url).toContain("Wisdom%20Editor_1.0.10_x64-setup.exe");
  });

  it("throws when the signature file is missing", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wisdom-updater-"));
    const exePath = path.join(dir, "app.exe");
    writeFileSync(exePath, "fake");

    expect(() =>
      writeManifestFile({
        exePath,
        repo: "Endy-fei/wisdom-editor",
        version: "1.0.10",
        outDir: dir,
        now: new Date("2026-09-07T01:00:00.000Z"),
      })
    ).toThrow(/\.sig/);
  });

  it("exits non-zero from the CLI when the installer is missing", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wisdom-updater-"));
    expect(() =>
      execFileSync(
        process.execPath,
        [
          scriptPath,
          "--exe",
          path.join(dir, "missing.exe"),
          "--version",
          "1.0.10",
          "--repo",
          "Endy-fei/wisdom-editor",
          "--out",
          dir,
        ],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
      )
    ).toThrow();
  });

  it("CLI writes latest.json into --out", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wisdom-updater-"));
    const outDir = path.join(dir, "out");
    mkdirSync(outDir);
    const exePath = path.join(dir, "Wisdom Editor_1.0.10_x64-setup.exe");
    writeFileSync(exePath, "fake");
    writeFileSync(`${exePath}.sig`, "cli-sig");

    execFileSync(
      process.execPath,
      [
        scriptPath,
        "--exe",
        exePath,
        "--version",
        "1.0.10",
        "--repo",
        "Endy-fei/wisdom-editor",
        "--out",
        outDir,
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
    );

    expect(existsSync(path.join(outDir, "latest.json"))).toBe(true);
  });
});
