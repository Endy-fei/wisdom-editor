import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type { TauriHost } from "../tauriBridge";
import { installUpdate, runCheck, type CheckResult } from "./checkUpdate";

type Available = Extract<CheckResult, { kind: "available" }>;

type DialogState =
  | { status: "hidden" }
  | { status: "checking" }
  | { status: "available"; result: Available }
  | { status: "confirmSave"; result: Available }
  | { status: "downloading"; percent: number }
  | { status: "latest"; currentVersion: string }
  | { status: "error"; message: string };

export function UpdateDialog({ host }: { host: TauriHost }) {
  const [state, setState] = useState<DialogState>({ status: "hidden" });
  const skippedAuto = useRef(false);
  const busy = useRef(false);

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    const timer = window.setTimeout(() => {
      if (skippedAuto.current || busy.current) return;
      busy.current = true;
      void (async () => {
        const result = await runCheck();
        busy.current = false;
        if (skippedAuto.current) return;
        if (result.kind === "available") {
          setState({ status: "available", result });
        } else if (result.kind === "error") {
          console.warn("自动检查更新失败", result.message);
        }
      })();
    }, 800);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen("menu-check-update", () => {
      if (busy.current) return;
      void (async () => {
        busy.current = true;
        setState({ status: "checking" });
        const result = await runCheck();
        busy.current = false;
        if (result.kind === "available") {
          setState({ status: "available", result });
        } else if (result.kind === "latest") {
          setState({ status: "latest", currentVersion: result.currentVersion });
        } else {
          setState({ status: "error", message: "检查更新失败，请稍后重试" });
        }
      })();
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  const close = () => setState({ status: "hidden" });

  const skip = () => {
    skippedAuto.current = true;
    close();
  };

  const startInstall = async (result: Available) => {
    busy.current = true;
    setState({ status: "downloading", percent: 0 });
    try {
      await installUpdate(result.update, (percent) => {
        setState({ status: "downloading", percent });
      });
    } catch (e) {
      busy.current = false;
      setState({
        status: "error",
        message: "下载或安装更新失败",
      });
      console.warn("安装更新失败", e);
    }
  };

  const onUpdateNow = (result: Available) => {
    if (host.isDirty) {
      setState({ status: "confirmSave", result });
      return;
    }
    void startInstall(result);
  };

  const onSaveAndUpdate = async (result: Available) => {
    await host.save();
    if (host.isDirty) {
      setState({ status: "error", message: "保存失败，已取消更新" });
      return;
    }
    void startInstall(result);
  };

  if (state.status === "hidden") return null;

  return (
    <div className="update-dialog-backdrop" role="presentation">
      <div className="update-dialog" role="dialog" aria-modal="true">
        {state.status === "checking" && (
          <>
            <h2 className="update-dialog-title">检查更新</h2>
            <p className="update-dialog-body">正在检查更新…</p>
          </>
        )}

        {state.status === "available" && (
          <>
            <h2 className="update-dialog-title">发现新版本</h2>
            <p className="update-dialog-body">
              当前版本 {state.result.currentVersion} → {state.result.nextVersion}
            </p>
            <div className="update-dialog-actions">
              <button type="button" className="btn" onClick={() => onUpdateNow(state.result)}>
                立即更新
              </button>
              <button type="button" className="btn" onClick={skip}>
                以后再说
              </button>
            </div>
          </>
        )}

        {state.status === "confirmSave" && (
          <>
            <h2 className="update-dialog-title">未保存的修改</h2>
            <p className="update-dialog-body">
              当前文件未保存，更新将关闭应用。是否先保存？
            </p>
            <div className="update-dialog-actions">
              <button
                type="button"
                className="btn"
                onClick={() => void onSaveAndUpdate(state.result)}
              >
                保存并更新
              </button>
              <button type="button" className="btn" onClick={() => void startInstall(state.result)}>
                不保存并更新
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setState({ status: "available", result: state.result })}
              >
                取消
              </button>
            </div>
          </>
        )}

        {state.status === "downloading" && (
          <>
            <h2 className="update-dialog-title">正在下载更新</h2>
            <p className="update-dialog-body">{state.percent}%</p>
            <div className="update-dialog-progress" aria-valuenow={state.percent} aria-valuemin={0} aria-valuemax={100}>
              <div
                className="update-dialog-progress-bar"
                style={{ width: `${state.percent}%` }}
              />
            </div>
          </>
        )}

        {state.status === "latest" && (
          <>
            <h2 className="update-dialog-title">检查更新</h2>
            <p className="update-dialog-body">当前已是最新版本 {state.currentVersion}</p>
            <div className="update-dialog-actions">
              <button type="button" className="btn" onClick={close}>
                确定
              </button>
            </div>
          </>
        )}

        {state.status === "error" && (
          <>
            <h2 className="update-dialog-title">检查更新</h2>
            <p className="update-dialog-body">{state.message}</p>
            <div className="update-dialog-actions">
              <button type="button" className="btn" onClick={close}>
                确定
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
