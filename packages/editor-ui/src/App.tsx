import { useCallback, useEffect, useState } from "react";
import type { WisdomRoot, WisdomTemplates } from "@wisdom/core";
import { DataSetBatchDialog } from "./components/DataSetBatchDialog";
import { DataSetInsertDialog } from "./components/DataSetInsertDialog";
import { MergeWizard } from "./components/MergeWizard";
import type { DataSetBatchFile, HostBridge, MergeFilePayload, RecentItem } from "./bridge";
import { isDarkTheme, observeHostTheme, syncHostThemeClass } from "./theme";
import { applyUiStyle } from "./uiStyles";
import { MeterTab } from "./components/MeterTab";
import { SchemeTab } from "./components/SchemeTab";
import { TestItemTab } from "./components/TestItemTab";
import { ResultTab } from "./components/ResultTab";
import { MetaTab } from "./components/MetaTab";
import { JsonTab } from "./components/JsonTab";
import { LoadingPane } from "./components/LoadingPane";
import { BrandMark } from "./components/BrandMark";
import { afterNextPaint } from "./paint";

const TABS = [
  "电表信息",
  "检定方案",
  "测试项目",
  "结果明细",
  "证书/人员",
  "原始 JSON",
] as const;

type TabName = (typeof TABS)[number];

function isMissingRecent(item: RecentItem): boolean {
  return item.exists === false;
}

export function WisdomEditorApp({ bridge }: { bridge: HostBridge }) {
  const [tab, setTab] = useState<TabName>("电表信息");
  const [data, setData] = useState<WisdomRoot | null>(null);
  const [templates, setTemplates] = useState<WisdomTemplates | null>(null);
  const [fileName, setFileName] = useState("");
  const [filePath, setFilePath] = useState("");
  const [dirty, setDirty] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [welcome, setWelcome] = useState(false);
  const [recent, setRecent] = useState<RecentItem[]>([]);
  const [savedFlash, setSavedFlash] = useState(false);
  const [missingItem, setMissingItem] = useState<RecentItem | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [insertOpen, setInsertOpen] = useState(false);
  const [batchFiles, setBatchFiles] = useState<DataSetBatchFile[] | null>(null);
  const [batchSession, setBatchSession] = useState(0);
  const [mergeFiles, setMergeFiles] = useState<MergeFilePayload[] | undefined>(undefined);
  const [docGen, setDocGen] = useState(0);
  const [tabPainted, setTabPainted] = useState(false);
  const [jsonMounted, setJsonMounted] = useState(false);

  useEffect(() => syncHostThemeClass(), []);

  useEffect(() => {
    applyUiStyle(isDarkTheme());
    return observeHostTheme(() => applyUiStyle(isDarkTheme()));
  }, []);

  useEffect(() => {
    const unsubscribe = bridge.subscribe((msg) => {
      if (msg.type === "init") {
        setData(msg.data);
        setFileName(msg.fileName ?? "");
        setFilePath(msg.filePath ?? "");
        if (msg.templates) setTemplates(msg.templates);
        setWarnings(Array.isArray(msg.warnings) ? msg.warnings : []);
        setDirty(false);
        setWelcome(false);
        setMissingItem(null);
        setDocGen((n) => n + 1);
      } else if (msg.type === "welcome") {
        setWelcome(true);
        const list = Array.isArray(msg.recent) ? msg.recent : [];
        setRecent(list);
        setData(null);
        setTemplates(null);
        setFileName("");
        setFilePath("");
        setDirty(false);
        if (msg.missingPath) {
          const found = list.find((item) => item.path === msg.missingPath);
          setMissingItem(
            found ?? {
              path: msg.missingPath,
              name: msg.missingPath.split(/[/\\]/).pop() || msg.missingPath,
              exists: false,
            }
          );
        } else {
          setMissingItem(null);
        }
        setWarnings([]);
        setJsonMounted(false);
        setTabPainted(false);
      } else if (msg.type === "openMerge") {
        setMergeFiles(msg.files);
        setMergeOpen(true);
      } else if (msg.type === "openDataSetBatch") {
        setBatchSession((n) => n + 1);
        setBatchFiles(msg.files);
      } else if (msg.type === "warning" && typeof msg.text === "string") {
        setWarnings((prev) => [...prev, msg.text]);
      } else if (msg.type === "saved") {
        setDirty(false);
        setSavedFlash(true);
      }
    });
    bridge.ready();
    return unsubscribe;
  }, [bridge]);

  useEffect(() => {
    if (!missingItem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMissingItem(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [missingItem]);

  useEffect(() => {
    if (!savedFlash) return;
    const t = window.setTimeout(() => setSavedFlash(false), 2000);
    return () => window.clearTimeout(t);
  }, [savedFlash]);

  useEffect(() => {
    if (welcome) return;
    setTabPainted(false);
    return afterNextPaint(() => {
      if (tab === "原始 JSON") setJsonMounted(true);
      setTabPainted(true);
    });
  }, [tab, docGen, welcome]);

  const commit = useCallback(
    (next: WisdomRoot) => {
      setData(next);
      setDirty(true);
      bridge.commit(next);
    },
    [bridge]
  );

  const startMerge = useCallback(() => {
    if (!data) return;
    bridge.setMergeSession?.(true, filePath);
    setMergeFiles([
      {
        path: filePath,
        name: fileName || "file.wisdom",
        data,
      },
    ]);
    setMergeOpen(true);
  }, [bridge, data, fileName, filePath]);

  useEffect(() => {
    if (!mergeOpen) return;
    bridge.setMergeSession?.(true, filePath);
    return () => {
      bridge.setMergeSession?.(false);
      bridge.closeMerge?.();
    };
  }, [bridge, mergeOpen, filePath]);

  const mergeOverlay = mergeOpen ? (
    <MergeWizard
      key="merge-wizard"
      bridge={bridge}
      initialFiles={mergeFiles}
      lockedBase
      onClose={() => {
        setMergeOpen(false);
        setMergeFiles(undefined);
      }}
    />
  ) : null;

  const batchOverlay = batchFiles ? (
    <DataSetBatchDialog
      key={batchSession}
      files={batchFiles}
      bridge={bridge}
      onClose={() => setBatchFiles(null)}
    />
  ) : null;

  if (welcome) {
    return (
      <div className="page welcome-page">
        <div className="welcome">
          <BrandMark />
          <p className="welcome-kicker">Wisdom Lab</p>
          <h1 className="welcome-title">Wisdom 编辑器</h1>
          <p className="welcome-text">打开 .wisdom 申校文件，开始编辑电表、方案与结果明细。</p>
          {warnings.length > 0 && (
            <div className="error-banner" role="alert">
              {warnings.map((w, i) => (
                <div key={`${i}-${w}`}>{w}</div>
              ))}
            </div>
          )}
          <div className="welcome-actions">
            {bridge.openFile && (
              <button type="button" className="btn primary" onClick={() => bridge.openFile?.()}>
                打开文件…
              </button>
            )}
          </div>
          {recent.length > 0 && (
            <div className="welcome-recent">
              <h2 className="section-title">最近打开</h2>
              <ul className="welcome-recent-list">
                {recent.map((item) => {
                  const missing = isMissingRecent(item);
                  return (
                    <li key={item.path}>
                      <button
                        type="button"
                        className={
                          missing
                            ? "btn welcome-recent-item welcome-recent-item-missing"
                            : "btn welcome-recent-item"
                        }
                        onClick={() => {
                          if (missing) setMissingItem(item);
                          else bridge.openRecent?.(item.path);
                        }}
                      >
                        <span className="welcome-recent-row">
                          <span className="welcome-recent-name">{item.name || item.path}</span>
                          {missing && <span className="welcome-recent-badge">文件不存在</span>}
                        </span>
                        <span className="welcome-recent-path">{item.path}</span>
                        {missing && (
                          <span className="welcome-recent-hint">点击以恢复文件或从列表移除</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
        {missingItem && (
          <div
            className="welcome-missing-overlay"
            role="presentation"
            onClick={() => setMissingItem(null)}
          >
            <div
              className="welcome-missing-dialog"
              role="dialog"
              aria-modal="true"
              aria-labelledby="welcome-missing-title"
              aria-describedby="welcome-missing-text"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 id="welcome-missing-title" className="welcome-missing-title">
                找不到文件
              </h3>
              <p id="welcome-missing-text" className="welcome-missing-text">
                「{missingItem.name || missingItem.path}」已不在原路径。请恢复文件，或从最近打开列表中移除。
              </p>
              <p className="welcome-missing-path">{missingItem.path}</p>
              <div className="welcome-missing-actions">
                {bridge.restoreRecent && (
                  <button
                    type="button"
                    className="btn primary"
                    autoFocus
                    onClick={() => {
                      const path = missingItem.path;
                      setMissingItem(null);
                      bridge.restoreRecent?.(path);
                    }}
                  >
                    恢复文件…
                  </button>
                )}
                {bridge.removeRecent && (
                  <button
                    type="button"
                    className="btn danger"
                    onClick={() => {
                      const path = missingItem.path;
                      setMissingItem(null);
                      bridge.removeRecent?.(path);
                    }}
                  >
                    从列表移除
                  </button>
                )}
                <button type="button" className="btn" onClick={() => setMissingItem(null)}>
                  取消
                </button>
              </div>
            </div>
          </div>
        )}
        {mergeOverlay}
        {batchOverlay}
      </div>
    );
  }

  if (!data || !templates) {
    return (
      <>
        <LoadingPane />
        {mergeOverlay}
        {batchOverlay}
      </>
    );
  }

  return (
    <div className="page">
      <header className="top">
        <BrandMark />
        <span className="title">{fileName || "未命名.wisdom"}</span>
        {dirty && <span className="dirty-badge">已修改</span>}
        {savedFlash && <span className="saved-badge">已保存</span>}
        <button type="button" className="btn small top-merge-btn" onClick={startMerge}>
          合并…
        </button>
        {bridge.insertDataSet && (
          <button
            type="button"
            className="btn small top-merge-btn"
            onClick={() => setInsertOpen(true)}
            disabled={!filePath}
          >
            写入数据库…
          </button>
        )}
      </header>
      {warnings.length > 0 && (
        <div className="warning-banner" role="alert">
          {warnings.map((w, i) => (
            <div key={`${i}-${w}`}>{w}</div>
          ))}
        </div>
      )}
      <nav className="tabs">
        {TABS.map((t) => (
          <button
            key={t}
            type="button"
            className={t === tab ? "tab active" : "tab"}
            onClick={() => {
              setTabPainted(false);
              setTab(t);
            }}
          >
            {t}
          </button>
        ))}
      </nav>
      <main className="main" aria-busy={!tabPainted}>
        {!tabPainted && <LoadingPane variant="fill" label="正在渲染…" />}
        {tabPainted && tab === "电表信息" && (
          <div className="tab-panel">
            <MeterTab data={data} templates={templates} onChange={commit} />
          </div>
        )}
        {tabPainted && tab === "检定方案" && (
          <div className="tab-panel">
            <SchemeTab data={data} templates={templates} onChange={commit} />
          </div>
        )}
        {tabPainted && tab === "测试项目" && (
          <div className="tab-panel">
            <TestItemTab data={data} templates={templates} onChange={commit} />
          </div>
        )}
        {tabPainted && tab === "结果明细" && (
          <div className="tab-panel">
            <ResultTab data={data} templates={templates} onChange={commit} />
          </div>
        )}
        {tabPainted && tab === "证书/人员" && (
          <div className="tab-panel">
            <MetaTab data={data} onChange={commit} />
          </div>
        )}
        {jsonMounted && (
          <JsonTab data={data} onApply={commit} active={tabPainted && tab === "原始 JSON"} />
        )}
      </main>
      {mergeOverlay}
      {batchOverlay}
      <DataSetInsertDialog
        open={insertOpen}
        data={data}
        filePath={filePath}
        dirty={dirty}
        bridge={bridge}
        onClose={() => setInsertOpen(false)}
      />
    </div>
  );
}
