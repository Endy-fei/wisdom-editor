import { useEffect, useMemo, useState } from "react";
import {
  renderDataSetInsert,
  resolveWisdomSaveTime,
  type DataSetConnectionTest,
  type SqlDialect,
} from "@wisdom/core";
import type { DataSetBatchFile, HostBridge } from "../bridge";

const STORAGE_KEY = "wisdom.dataSetInsert";

type SavedConnection = {
  dialect: SqlDialect;
  table: string;
  host: string;
  port: string;
  user: string;
  database: string;
  sqlitePath: string;
};

const DEFAULTS: SavedConnection = {
  dialect: "mysql",
  table: "data_set",
  host: "127.0.0.1",
  port: "3306",
  user: "root",
  database: "",
  sqlitePath: "",
};

function loadSaved(): SavedConnection {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<SavedConnection>;
    return {
      ...DEFAULTS,
      ...parsed,
      dialect: parsed.dialect === "sqlite" ? "sqlite" : "mysql",
    };
  } catch {
    return DEFAULTS;
  }
}

function pathKey(filePath: string): string {
  return filePath.replace(/[\\/]+/g, "\\").replace(/\\+$/g, "").toLowerCase();
}

function baseName(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || filePath;
}

function mergeFiles(current: DataSetBatchFile[], added: DataSetBatchFile[]): DataSetBatchFile[] {
  const next = [...current];
  const index = new Map(next.map((file, i) => [pathKey(file.path), i]));
  for (const file of added) {
    const key = pathKey(file.path);
    const at = index.get(key);
    if (at === undefined) {
      index.set(key, next.length);
      next.push(file);
    } else {
      next[at] = file;
    }
  }
  return next;
}

type Props = {
  files: DataSetBatchFile[];
  bridge: HostBridge;
  onClose: () => void;
};

export function DataSetBatchDialog({ files: initialFiles, bridge, onClose }: Props) {
  const saved = useMemo(loadSaved, []);
  const [files, setFiles] = useState(initialFiles);
  const [dialect, setDialect] = useState<SqlDialect>(saved.dialect);
  const [table, setTable] = useState(saved.table);
  const [host, setHost] = useState(saved.host);
  const [port, setPort] = useState(saved.port);
  const [user, setUser] = useState(saved.user);
  const [password, setPassword] = useState("");
  const [database, setDatabase] = useState(saved.database);
  const [sqlitePath, setSqlitePath] = useState(saved.sqlitePath);
  const [openedAt] = useState(() => new Date());
  const [busy, setBusy] = useState<"" | "test" | "write" | "pick">("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  useEffect(() => {
    const next: SavedConnection = { dialect, table, host, port, user, database, sqlitePath };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* ignore quota / private mode */
    }
  }, [dialect, table, host, port, user, database, sqlitePath]);

  useEffect(() => {
    setError("");
    setDone("");
  }, [dialect, table, host, port, user, password, database, sqlitePath, files]);

  const preview = useMemo(() => {
    const ready: { file: DataSetBatchFile; sql: string; saveTime: string }[] = [];
    const shown: Array<DataSetBatchFile & { saveTime?: string }> = [];
    for (const file of files) {
      const saveTime = resolveWisdomSaveTime(file.path, file.modifiedMs, openedAt);
      if (file.error) {
        shown.push(file);
        continue;
      }
      try {
        const sql = renderDataSetInsert(dialect, table, {
          id: file.id,
          schemeName: file.schemeName,
          saveTime,
          dataPath: file.path,
        });
        ready.push({ file, sql, saveTime });
        shown.push({ ...file, saveTime });
      } catch (e) {
        shown.push({
          ...file,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    }
    return { ready, shown };
  }, [files, dialect, table, openedAt]);

  function connectionFields(): DataSetConnectionTest | string {
    const portNumber = Number(port);
    if (dialect === "mysql") {
      if (!host.trim() || !user.trim() || !database.trim()) {
        return "请填写 MySQL 主机、用户和数据库名";
      }
      if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
        return "MySQL 端口无效";
      }
      return {
        dialect,
        table: table.trim(),
        mysql: {
          host: host.trim(),
          port: portNumber,
          user: user.trim(),
          password,
          database: database.trim(),
        },
      };
    }
    if (!sqlitePath.trim()) return "请指定 SQLite 数据库文件";
    return { dialect, table: table.trim(), sqlitePath: sqlitePath.trim() };
  }

  async function pickSqlite() {
    if (!bridge.pickSqliteFile) return;
    setError("");
    try {
      const picked = await bridge.pickSqliteFile();
      if (picked) setSqlitePath(picked);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function addFiles() {
    if (!bridge.pickDataSetFiles || busy) return;
    setBusy("pick");
    setError("");
    try {
      const picked = await bridge.pickDataSetFiles();
      if (picked?.length) setFiles((current) => mergeFiles(current, picked));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }

  async function testConnection() {
    if (!bridge.testDataSetConnection || busy) return;
    const fields = connectionFields();
    if (typeof fields === "string") {
      setError(fields);
      setDone("");
      return;
    }
    setBusy("test");
    setError("");
    setDone("");
    try {
      setDone(await bridge.testDataSetConnection(fields));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }

  async function write() {
    if (!bridge.insertDataSetMany || preview.ready.length === 0 || busy) return;
    const fields = connectionFields();
    if (typeof fields === "string") {
      setError(fields);
      setDone("");
      return;
    }
    setBusy("write");
    setError("");
    setDone("");
    try {
      const result = await bridge.insertDataSetMany({
        dialect,
        table: fields.table,
        sqlitePath: fields.sqlitePath,
        mysql: fields.mysql,
        rows: preview.ready.map(({ file, saveTime }) => ({
          id: file.id,
          schemeName: file.schemeName,
          dataPath: file.path,
          saveTime,
        })),
      });
      const skipped = [
        ...preview.shown.filter((file) => file.error).map((file) => `${baseName(file.path)}：${file.error}`),
        ...result.skipped.map((item) => `${baseName(item.path)}：${item.message}`),
      ];
      setDone(`已写入 ${result.inserted.length} 条到 ${fields.table}。`);
      if (skipped.length > 0) setError(skipped.join("\n"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }

  async function copySql() {
    if (preview.ready.length === 0) return;
    try {
      await navigator.clipboard.writeText(preview.ready.map((item) => item.sql).join("\n"));
      setDone("已复制插入语句。");
    } catch {
      setError("复制失败，请手动选择语句。");
    }
  }

  return (
    <div className="confirm-overlay" role="presentation" onClick={() => !busy && onClose()}>
      <div
        className="dataset-dialog dataset-batch-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dataset-batch-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id="dataset-batch-title" className="confirm-title">
          写入 data_set
        </h3>
        <p className="confirm-message">
          把选中的 .wisdom 按磁盘内容各写入一行。ID 用文件里的 ID，SchemeName 用方案名，SaveTime
          用文件名里的保存时间（没有则用文件修改时间），DataPath 用文件路径。
        </p>
        <div className="dataset-sql-head">
          <span>{files.length} 个文件，可写入 {preview.ready.length} 条</span>
          <span className="dataset-path-row">
            {bridge.pickDataSetFiles && (
              <button type="button" className="btn small" onClick={() => void addFiles()} disabled={!!busy}>
                {busy === "pick" ? "正在选择…" : "添加文件…"}
              </button>
            )}
            <button
              type="button"
              className="btn small"
              onClick={() => void copySql()}
              disabled={preview.ready.length === 0}
            >
              复制语句
            </button>
          </span>
        </div>
        <ul className="dataset-files">
          {preview.shown.map((file) => (
            <li key={pathKey(file.path)}>
              <div className="dataset-file-line">
                <span className="dataset-file-name">{baseName(file.path)}</span>
                <button
                  type="button"
                  className="btn small"
                  onClick={() =>
                    setFiles((current) => current.filter((item) => pathKey(item.path) !== pathKey(file.path)))
                  }
                  disabled={!!busy}
                >
                  移除
                </button>
              </div>
              {file.error ? (
                <span className="dataset-error">{file.error}</span>
              ) : (
                <span className="dataset-file-meta">
                  {file.id}
                  {file.schemeName ? ` · ${file.schemeName}` : ""}
                  {file.saveTime ? ` · ${file.saveTime}` : ""}
                </span>
              )}
            </li>
          ))}
        </ul>
        <div className="dataset-form">
          <label className="field">
            数据库
            <select value={dialect} onChange={(event) => setDialect(event.target.value as SqlDialect)}>
              <option value="mysql">MySQL</option>
              <option value="sqlite">SQLite</option>
            </select>
          </label>
          <label className="field">
            表名
            <input value={table} onChange={(event) => setTable(event.target.value)} spellCheck={false} />
          </label>
          {dialect === "mysql" ? (
            <>
              <label className="field">
                主机
                <input value={host} onChange={(event) => setHost(event.target.value)} spellCheck={false} />
              </label>
              <label className="field">
                端口
                <input value={port} onChange={(event) => setPort(event.target.value)} inputMode="numeric" />
              </label>
              <label className="field">
                用户
                <input value={user} onChange={(event) => setUser(event.target.value)} spellCheck={false} />
              </label>
              <label className="field">
                密码
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                />
              </label>
              <label className="field dataset-span">
                数据库名
                <input
                  value={database}
                  onChange={(event) => setDatabase(event.target.value)}
                  spellCheck={false}
                />
              </label>
            </>
          ) : (
            <label className="field dataset-span">
              数据库文件
              <span className="dataset-path-row">
                <input
                  value={sqlitePath}
                  onChange={(event) => setSqlitePath(event.target.value)}
                  spellCheck={false}
                  placeholder="数据库文件的完整路径"
                />
                {bridge.pickSqliteFile && (
                  <button type="button" className="btn small" onClick={() => void pickSqlite()}>
                    浏览…
                  </button>
                )}
              </span>
            </label>
          )}
        </div>
        {error && <p className="dataset-error dataset-batch-note">{error}</p>}
        {done && <p className="dataset-done">{done}</p>}
        <div className="confirm-actions">
          <button type="button" className="btn" onClick={onClose} disabled={!!busy}>
            关闭
          </button>
          {bridge.testDataSetConnection && (
            <button type="button" className="btn" onClick={() => void testConnection()} disabled={!!busy}>
              {busy === "test" ? "正在测试…" : "测试连接"}
            </button>
          )}
          <button
            type="button"
            className="btn primary"
            onClick={() => void write()}
            disabled={!!busy || preview.ready.length === 0 || !bridge.insertDataSetMany}
          >
            {busy === "write" ? "正在写入…" : `写入 ${preview.ready.length} 条`}
          </button>
        </div>
      </div>
    </div>
  );
}
