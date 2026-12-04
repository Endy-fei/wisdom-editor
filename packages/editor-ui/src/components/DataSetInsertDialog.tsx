import { useEffect, useMemo, useState } from "react";
import {
  dataSetRowFromWisdom,
  resolveWisdomSaveTime,
  saveTimeFromWisdomName,
  renderDataSetInsert,
  type DataSetConnectionTest,
  type DataSetInsertRequest,
  type SqlDialect,
  type WisdomRoot,
} from "@wisdom/core";
import type { HostBridge } from "../bridge";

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

type Props = {
  open: boolean;
  data: WisdomRoot;
  filePath: string;
  dirty: boolean;
  bridge: HostBridge;
  onClose: () => void;
};

export function DataSetInsertDialog({ open, data, filePath, dirty, bridge, onClose }: Props) {
  const saved = useMemo(loadSaved, []);
  const [dialect, setDialect] = useState<SqlDialect>(saved.dialect);
  const [table, setTable] = useState(saved.table);
  const [host, setHost] = useState(saved.host);
  const [port, setPort] = useState(saved.port);
  const [user, setUser] = useState(saved.user);
  const [password, setPassword] = useState("");
  const [database, setDatabase] = useState(saved.database);
  const [sqlitePath, setSqlitePath] = useState(saved.sqlitePath);
  const [saveTime, setSaveTime] = useState("");
  const [busy, setBusy] = useState<"" | "test" | "write">("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError("");
    setDone("");
    setCopied(false);
    setBusy("");
    const named = saveTimeFromWisdomName(filePath);
    if (named) {
      setSaveTime(named);
      return;
    }
    let cancelled = false;
    void (async () => {
      let modifiedMs: number | null = null;
      try {
        modifiedMs = (await bridge.wisdomModifiedAt?.(filePath)) ?? null;
      } catch {
        modifiedMs = null;
      }
      if (!cancelled) setSaveTime(resolveWisdomSaveTime(filePath, modifiedMs));
    })();
    return () => {
      cancelled = true;
    };
  }, [open, filePath, bridge]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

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
  }, [dialect, table, host, port, user, password, database, sqlitePath]);

  const preview = useMemo(() => {
    if (!open) return { sql: "", error: "", row: undefined };
    try {
      const row = dataSetRowFromWisdom(data, filePath, new Date());
      row.saveTime = saveTime || resolveWisdomSaveTime(filePath);
      return { sql: renderDataSetInsert(dialect, table, row), error: "", row };
    } catch (e) {
      return {
        sql: "",
        error: e instanceof Error ? e.message : String(e),
        row: undefined,
      };
    }
  }, [open, data, filePath, saveTime, dialect, table]);

  if (!open) return null;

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
    if (!sqlitePath.trim()) {
      return "请指定 SQLite 数据库文件";
    }
    return { dialect, table: table.trim(), sqlitePath: sqlitePath.trim() };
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
    if (!bridge.insertDataSet || !preview.row || dirty || busy) return;
    const fields = connectionFields();
    if (typeof fields === "string") {
      setError(fields);
      setDone("");
      return;
    }
    const request: DataSetInsertRequest = {
      dialect,
      table: fields.table,
      ...preview.row,
      sqlitePath: fields.sqlitePath,
      mysql: fields.mysql,
    };
    setBusy("write");
    setError("");
    setDone("");
    try {
      await bridge.insertDataSet(request);
      setDone(`已写入 ${request.table}。`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }

  async function copySql() {
    if (!preview.sql) return;
    try {
      await navigator.clipboard.writeText(preview.sql);
      setCopied(true);
    } catch {
      setError("复制失败，请手动选择语句。");
    }
  }

  return (
    <div className="confirm-overlay" role="presentation" onClick={() => !busy && onClose()}>
      <div
        className="dataset-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dataset-insert-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id="dataset-insert-title" className="confirm-title">
          写入 data_set
        </h3>
        <p className="confirm-message">
          按检定软件保存数据集的方式插入一行：ID 用文件里的 ID，SchemeName 用方案名，SaveTime
          用文件名里的保存时间（没有则用文件修改时间），DataPath 用这份 .wisdom 的路径。
        </p>
        {dirty && (
          <p className="dataset-warn">文件有未保存的修改。请先保存，再写入磁盘上的路径。</p>
        )}
        <div className="dataset-form">
          <label className="field">
            数据库
            <select
              value={dialect}
              onChange={(event) => setDialect(event.target.value as SqlDialect)}
            >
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
        {preview.row && (
          <dl className="dataset-row">
            <div>
              <dt>ID</dt>
              <dd>{preview.row.id}</dd>
            </div>
            <div>
              <dt>SchemeName</dt>
              <dd>{preview.row.schemeName || "（空）"}</dd>
            </div>
            <div>
              <dt>SaveTime</dt>
              <dd>{preview.row.saveTime}</dd>
            </div>
            <div>
              <dt>DataPath</dt>
              <dd>{preview.row.dataPath}</dd>
            </div>
          </dl>
        )}
        <div className="dataset-sql-head">
          <span>插入语句</span>
          <button type="button" className="btn small" onClick={() => void copySql()} disabled={!preview.sql}>
            {copied ? "已复制" : "复制"}
          </button>
        </div>
        <pre className="dataset-sql">{preview.sql || preview.error}</pre>
        {error && <p className="dataset-error">{error}</p>}
        {done && <p className="dataset-done">{done}</p>}
        <div className="confirm-actions">
          <button type="button" className="btn" onClick={onClose} disabled={!!busy}>
            关闭
          </button>
          {bridge.testDataSetConnection && (
            <button
              type="button"
              className="btn"
              onClick={() => void testConnection()}
              disabled={!!busy}
            >
              {busy === "test" ? "正在测试…" : "测试连接"}
            </button>
          )}
          <button
            type="button"
            className="btn primary"
            onClick={() => void write()}
            disabled={!!busy || dirty || !preview.row || !bridge.insertDataSet}
          >
            {busy === "write" ? "正在写入…" : "写入"}
          </button>
        </div>
      </div>
    </div>
  );
}
