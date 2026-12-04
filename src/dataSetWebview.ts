import fs from "fs";
import * as vscode from "vscode";
import type { HostToWebview, WebviewToHost } from "./messages";
import { insertDataSet, testDataSetConnection } from "./dataSetInsertIo";

export async function handleDataSetWebviewMessage(
  webview: vscode.Webview,
  raw: WebviewToHost
): Promise<boolean> {
  if (raw.type === "pickSqliteFile") {
    try {
      const uris = await vscode.window.showOpenDialog({
        canSelectMany: false,
        canSelectFiles: true,
        canSelectFolders: false,
        filters: { SQLite: ["db", "db3", "sqlite", "sqlite3"] },
        title: "选择 SQLite 数据库",
      });
      const msg: HostToWebview = {
        type: "sqliteFilePicked",
        requestId: raw.requestId,
        path: uris?.[0]?.fsPath ?? null,
      };
      void webview.postMessage(msg);
    } catch (e) {
      const msg: HostToWebview = {
        type: "sqliteFilePicked",
        requestId: raw.requestId,
        path: null,
        error: e instanceof Error ? e.message : String(e),
      };
      void webview.postMessage(msg);
    }
    return true;
  }

  if (raw.type === "wisdomModifiedAt") {
    let modifiedMs: number | null = null;
    try {
      const stat = fs.statSync(raw.path);
      modifiedMs = stat.isFile() ? stat.mtimeMs : null;
    } catch {
      modifiedMs = null;
    }
    const msg: HostToWebview = { type: "wisdomModifiedAt", requestId: raw.requestId, modifiedMs };
    void webview.postMessage(msg);
    return true;
  }

  if (raw.type === "testDataSetConnection") {
    try {
      const message = await testDataSetConnection(raw);
      const msg: HostToWebview = {
        type: "dataSetConnectionTested",
        requestId: raw.requestId,
        message,
      };
      void webview.postMessage(msg);
    } catch (e) {
      const msg: HostToWebview = {
        type: "dataSetConnectionTested",
        requestId: raw.requestId,
        error: e instanceof Error ? e.message : String(e),
      };
      void webview.postMessage(msg);
    }
    return true;
  }

  if (raw.type !== "insertDataSet") {
    return false;
  }

  try {
    await insertDataSet(raw);
    const msg: HostToWebview = { type: "dataSetInserted", requestId: raw.requestId };
    void webview.postMessage(msg);
  } catch (e) {
    const msg: HostToWebview = {
      type: "dataSetInserted",
      requestId: raw.requestId,
      error: e instanceof Error ? e.message : String(e),
    };
    void webview.postMessage(msg);
  }
  return true;
}
