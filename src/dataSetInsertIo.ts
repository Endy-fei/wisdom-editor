import fs from "fs";
import { createRequire } from "node:module";
import {
  DATA_SET_DUPLICATE_MESSAGE,
  assertDataSetRow,
  assertTableName,
  dataSetInsertSql,
  type DataSetConnectionTest,
  type DataSetInsertRequest,
  type MysqlConnection,
} from "@wisdom/core";

type SqliteError = Error & { code?: string };

type SqliteStatement = {
  run(...params: string[]): { changes?: number | bigint };
  get(...params: string[]): unknown;
};

type NodeSqlite = {
  DatabaseSync: new (
    filename: string,
    options?: { readOnly?: boolean }
  ) => {
    prepare(sql: string): SqliteStatement;
    close(): void;
  };
};

function duplicateMessage(error: unknown): string | undefined {
  const err = error as SqliteError;
  const code = err?.code ?? "";
  const text = err instanceof Error ? err.message : String(error);
  if (
    code === "SQLITE_CONSTRAINT_PRIMARYKEY" ||
    code === "SQLITE_CONSTRAINT_UNIQUE" ||
    code === "ER_DUP_ENTRY" ||
    text.includes("UNIQUE constraint failed") ||
    text.includes("Duplicate entry")
  ) {
    return DATA_SET_DUPLICATE_MESSAGE;
  }
  return undefined;
}

function explainInsertError(error: unknown): Error {
  const duplicate = duplicateMessage(error);
  if (duplicate) {
    return new Error(duplicate);
  }
  const text = error instanceof Error ? error.message : String(error);
  if (text.includes("Cannot find module") || text.includes("MODULE_NOT_FOUND")) {
    return new Error("缺少数据库驱动。请在仓库根目录执行 npm install 后重试。");
  }
  if (
    text.startsWith("找不到") ||
    text.startsWith("请") ||
    text.startsWith("当前") ||
    text.startsWith("打开") ||
    text.startsWith("没有") ||
    text.startsWith("缺少") ||
    text.startsWith("MySQL") ||
    text.startsWith("主键") ||
    text.startsWith("数据集") ||
    text.startsWith("方案") ||
    text.startsWith("保存") ||
    text.startsWith("DataPath") ||
    text.startsWith("表名") ||
    text.startsWith("ID ")
  ) {
    return error instanceof Error ? error : new Error(text);
  }
  return new Error(`写入失败：${text}`);
}

function paramsOf(request: DataSetInsertRequest): [string, string, string, string] {
  assertTableName(request.table);
  const row = {
    id: request.id,
    schemeName: request.schemeName,
    saveTime: request.saveTime,
    dataPath: request.dataPath,
  };
  assertDataSetRow(request.dialect, row);
  return [row.id, row.schemeName, row.saveTime, row.dataPath];
}

function requireSqlitePath(path: string | undefined): string {
  const file = path?.trim() ?? "";
  if (!file) {
    throw new Error("请指定 SQLite 数据库文件");
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    throw new Error("找不到 SQLite 数据库文件");
  }
  return file;
}

function requireMysql(mysql: MysqlConnection | undefined): MysqlConnection {
  if (!mysql) {
    throw new Error("请填写 MySQL 连接");
  }
  const host = mysql.host.trim();
  const user = mysql.user.trim();
  const database = mysql.database.trim();
  if (!host || !user || !database) {
    throw new Error("请填写 MySQL 主机、用户和数据库名");
  }
  if (!Number.isInteger(mysql.port) || mysql.port < 1 || mysql.port > 65535) {
    throw new Error("MySQL 端口无效");
  }
  return { ...mysql, host, user, database };
}

const nodeRequire = createRequire(__filename);

async function loadSqlite(): Promise<NodeSqlite> {
  try {
    // 不用 new Function + import()：Vitest 在 vm 里执行时会抛 ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING。
    const specifier = ["node", "sqlite"].join(":");
    return nodeRequire(specifier) as NodeSqlite;
  } catch {
    throw new Error("当前环境不能直接打开 SQLite。请使用桌面版，或升级到带 Node.js 22 的编辑器。");
  }
}

function tableFoundMessage(table: string, found: boolean): string {
  if (!found) {
    throw new Error(`已连上数据库，但找不到表 ${table}。`);
  }
  return `已连接，表 ${table} 存在。`;
}

async function insertSqlite(request: DataSetInsertRequest, values: string[]): Promise<void> {
  const path = requireSqlitePath(request.sqlitePath);
  const sqlite = await loadSqlite();
  const db = new sqlite.DatabaseSync(path);
  try {
    const sql = dataSetInsertSql("sqlite", request.table);
    const info = db.prepare(sql).run(...values);
    if (Number(info.changes ?? 0) !== 1) {
      throw new Error("没有写入任何行");
    }
  } finally {
    db.close();
  }
}

async function openMysql(mysql: MysqlConnection) {
  const driver = await import("mysql2/promise");
  return driver.createConnection({
    host: mysql.host,
    port: mysql.port,
    user: mysql.user,
    password: mysql.password,
    database: mysql.database,
    connectTimeout: 8000,
  });
}

async function insertMysql(request: DataSetInsertRequest, values: string[]): Promise<void> {
  const mysql = requireMysql(request.mysql);
  const conn = await openMysql(mysql);
  try {
    const sql = dataSetInsertSql("mysql", request.table);
    const [result] = await conn.execute(sql, values);
    const affected = (result as { affectedRows?: number }).affectedRows;
    if (affected !== 1) {
      throw new Error("没有写入任何行");
    }
  } finally {
    await conn.end();
  }
}

async function testSqlite(request: DataSetConnectionTest): Promise<string> {
  const table = assertTableName(request.table);
  const path = requireSqlitePath(request.sqlitePath);
  const sqlite = await loadSqlite();
  const db = new sqlite.DatabaseSync(path, { readOnly: true });
  try {
    const row = db
      .prepare(
        "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ? COLLATE NOCASE"
      )
      .get(table) as { n?: number } | undefined;
    return tableFoundMessage(table, Number(row?.n ?? 0) > 0);
  } finally {
    db.close();
  }
}

async function testMysql(request: DataSetConnectionTest): Promise<string> {
  const table = assertTableName(request.table);
  const mysql = requireMysql(request.mysql);
  const conn = await openMysql(mysql);
  try {
    const [rows] = await conn.query(
      "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND LOWER(table_name) = LOWER(?)",
      [table]
    );
    const count = Number((rows as Array<{ n?: number | string | bigint }>)[0]?.n ?? 0);
    return tableFoundMessage(table, count > 0);
  } finally {
    await conn.end();
  }
}

export async function testDataSetConnection(request: DataSetConnectionTest): Promise<string> {
  try {
    if (request.dialect === "sqlite") {
      return await testSqlite(request);
    }
    if (request.dialect === "mysql") {
      return await testMysql(request);
    }
    throw new Error("不支持的数据库类型");
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    if (text.includes("Cannot find module") || text.includes("MODULE_NOT_FOUND")) {
      throw new Error("缺少数据库驱动。请在仓库根目录执行 npm install 后重试。");
    }
    if (
      text.startsWith("找不到") ||
      text.startsWith("请") ||
      text.startsWith("已连上") ||
      text.startsWith("打开") ||
      text.startsWith("连接") ||
      text.startsWith("缺少") ||
      text.startsWith("MySQL") ||
      text.startsWith("表名") ||
      text.startsWith("不支持") ||
      text.startsWith("当前")
    ) {
      throw error instanceof Error ? error : new Error(text);
    }
    throw new Error(`连接失败：${text}`);
  }
}

export async function insertDataSet(request: DataSetInsertRequest): Promise<void> {
  const values = paramsOf(request);
  try {
    if (request.dialect === "sqlite") {
      await insertSqlite(request, values);
      return;
    }
    if (request.dialect === "mysql") {
      await insertMysql(request, values);
      return;
    }
    throw new Error("不支持的数据库类型");
  } catch (error) {
    throw explainInsertError(error);
  }
}
