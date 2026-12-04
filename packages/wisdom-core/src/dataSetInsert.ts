import type { WisdomRoot } from "./types";

/** Matches TestingApp `data_set`: one row per saved .wisdom file. */
export type SqlDialect = "mysql" | "sqlite";

export type DataSetInsertRow = {
  id: string;
  schemeName: string;
  saveTime: string;
  dataPath: string;
};

export type MysqlConnection = {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
};

export type DataSetInsertRequest = {
  dialect: SqlDialect;
  table: string;
  id: string;
  schemeName: string;
  saveTime: string;
  dataPath: string;
  sqlitePath?: string;
  mysql?: MysqlConnection;
};

/** Connection fields only. Does not insert a row. */
export type DataSetConnectionTest = {
  dialect: SqlDialect;
  table: string;
  sqlitePath?: string;
  mysql?: MysqlConnection;
};

export const DATA_SET_DUPLICATE_MESSAGE = "主键已存在，这条数据集已经在表里";

const TABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const SAVE_TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

/** Column names from TestingApp migrations. MySQL created `id`; SQLite created `ID`. */
const COLUMNS: Record<SqlDialect, readonly [string, string, string, string]> = {
  mysql: ["id", "SchemeName", "SaveTime", "DataPath"],
  sqlite: ["ID", "SchemeName", "SaveTime", "DataPath"],
};

export function formatSaveTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** TestingApp names a saved file `{方案名}_{yyyyMMddHHmmss}.wisdom` at the same moment as SaveTime. */
const WISDOM_SAVE_STAMP = /_(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\.wisdom$/i;

export function saveTimeFromWisdomName(filePath: string): string | undefined {
  const name = filePath.split(/[/\\]/).pop() ?? "";
  const match = WISDOM_SAVE_STAMP.exec(name);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return undefined;
  }
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return undefined;
  }
  return `${match[1]}-${match[2]}-${match[3]} ${match[4]}:${match[5]}:${match[6]}`;
}

/** File-name stamp, then the file's last write time, then `now`. */
export function resolveWisdomSaveTime(
  filePath: string,
  modifiedMs?: number | null,
  now: Date = new Date()
): string {
  const named = saveTimeFromWisdomName(filePath);
  if (named) return named;
  if (typeof modifiedMs === "number" && Number.isFinite(modifiedMs)) {
    return formatSaveTime(new Date(modifiedMs));
  }
  return formatSaveTime(now);
}

export function assertTableName(table: string): string {
  const name = table.trim();
  if (!TABLE_NAME.test(name) || name.length > 64) {
    throw new Error("表名只能包含字母、数字和下划线，且不能以数字开头");
  }
  return name;
}

export function dataSetRowFromWisdom(
  data: WisdomRoot,
  dataPath: string,
  now: Date = new Date()
): DataSetInsertRow {
  const id = typeof data.ID === "string" ? data.ID.trim() : "";
  if (!id) {
    throw new Error("数据集 ID 为空，无法写入");
  }
  const schemeName = typeof data.Scheme?.Name === "string" ? data.Scheme.Name : "";
  const path = dataPath.trim();
  if (!path) {
    throw new Error("当前文件还没有保存路径");
  }
  return {
    id,
    schemeName,
    saveTime: formatSaveTime(now),
    dataPath: path,
  };
}

export function assertDataSetRow(dialect: SqlDialect, row: DataSetInsertRow): void {
  if (!row.id.trim()) {
    throw new Error("数据集 ID 为空，无法写入");
  }
  if (!SAVE_TIME.test(row.saveTime)) {
    throw new Error("保存时间格式应为 yyyy-MM-dd HH:mm:ss");
  }
  if (!row.dataPath.trim()) {
    throw new Error("DataPath 为空");
  }
  if (dialect === "mysql") {
    if (row.id.length > 50) {
      throw new Error("ID 超过 MySQL data_set.id 的 50 个字符");
    }
    if (row.schemeName.length > 50) {
      throw new Error("方案名超过 MySQL data_set.SchemeName 的 50 个字符");
    }
  }
}

export function quoteIdent(dialect: SqlDialect, name: string): string {
  if (dialect === "mysql") {
    return `\`${name.replace(/`/g, "``")}\``;
  }
  return `"${name.replace(/"/g, '""')}"`;
}

/** Parameterized INSERT. Placeholders are `?` for both drivers. */
export function dataSetInsertSql(dialect: SqlDialect, table: string): string {
  const name = assertTableName(table);
  const cols = COLUMNS[dialect].map((column) => quoteIdent(dialect, column)).join(", ");
  return `INSERT INTO ${quoteIdent(dialect, name)} (${cols}) VALUES (?, ?, ?, ?)`;
}

function sqlLiteral(dialect: SqlDialect, value: string): string {
  if (dialect === "mysql") {
    const escaped = value
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/\0/g, "\\0")
      .replace(/\n/g, "\\n")
      .replace(/\r/g, "\\r")
      .replace(/\u001a/g, "\\Z");
    return `'${escaped}'`;
  }
  return `'${value.replace(/'/g, "''")}'`;
}

/** Statement with literals, for preview and copy. Execution uses parameters. */
export function renderDataSetInsert(
  dialect: SqlDialect,
  table: string,
  row: DataSetInsertRow
): string {
  assertDataSetRow(dialect, row);
  const sql = dataSetInsertSql(dialect, table);
  const values = [row.id, row.schemeName, row.saveTime, row.dataPath]
    .map((value) => sqlLiteral(dialect, value))
    .join(", ");
  return sql.replace("?, ?, ?, ?", values) + ";";
}
