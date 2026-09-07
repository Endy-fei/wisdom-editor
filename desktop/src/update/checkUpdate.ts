import { getVersion } from "@tauri-apps/api/app";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { downloadProgress } from "./progress";

export type CheckResult =
  | {
      kind: "available";
      update: Update;
      currentVersion: string;
      nextVersion: string;
    }
  | { kind: "latest"; currentVersion: string }
  | { kind: "error"; message: string };

export async function runCheck(): Promise<CheckResult> {
  try {
    const currentVersion = await getVersion();
    const update = await check({ timeout: 15_000 });
    if (!update) {
      return { kind: "latest", currentVersion };
    }
    return {
      kind: "available",
      update,
      currentVersion: update.currentVersion || currentVersion,
      nextVersion: update.version,
    };
  } catch (e) {
    return {
      kind: "error",
      message: e instanceof Error ? e.message : String(e),
    };
  }
}

export async function installUpdate(
  update: Update,
  onProgress: (percent: number) => void
): Promise<void> {
  let contentLength: number | undefined;
  let downloaded = 0;
  await update.downloadAndInstall((event) => {
    if (event.event === "Started") {
      contentLength = event.data.contentLength;
      downloaded = 0;
      onProgress(downloadProgress(contentLength, downloaded));
      return;
    }
    if (event.event === "Progress") {
      downloaded += event.data.chunkLength;
      onProgress(downloadProgress(contentLength, downloaded));
      return;
    }
    onProgress(100);
  });
  try {
    await relaunch();
  } catch {
    // Windows NSIS installer may already have exited this process.
  }
}
