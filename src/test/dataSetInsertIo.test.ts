import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import { DATA_SET_DUPLICATE_MESSAGE } from "@wisdom/core";
import { insertDataSet, testDataSetConnection } from "../dataSetInsertIo";

type SqliteDb = {
  exec(sql: string): void;
  prepare(sql: string): { get(): unknown };
  close(): void;
};

async function openSqlite(file: string, readOnly = false): Promise<SqliteDb> {
  const specifier = ["node", "sqlite"].join(":");
  const load = new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<{
    DatabaseSync: new (filename: string, options?: { readOnly?: boolean }) => SqliteDb;
  }>;
  const mod = await load(specifier);
  return new mod.DatabaseSync(file, { readOnly });
}

const files: string[] = [];

function tempDb(): string {
  const file = path.join(os.tmpdir(), `wisdom-data-set-${Date.now()}-${Math.random().toString(16).slice(2)}.db3`);
  files.push(file);
  return file;
}

afterEach(() => {
  for (const file of files.splice(0)) {
    try {
      fs.rmSync(file);
    } catch {
      /* already gone */
    }
  }
});

describe("insertDataSet sqlite", () => {
  it("inserts one data_set row and rejects a duplicate id", async () => {
    const file = tempDb();
    const db = await openSqlite(file);
    db.exec(`
      CREATE TABLE data_set (
        ID NVARCHAR(255) NOT NULL,
        SchemeName NVARCHAR(255),
        SaveTime DATETIME NOT NULL,
        DataPath NVARCHAR(255),
        PRIMARY KEY (ID)
      )
    `);
    db.close();

    await insertDataSet({
      dialect: "sqlite",
      table: "data_set",
      id: "abc123",
      schemeName: "基本误差",
      saveTime: "2026-12-03 17:19:08",
      dataPath: "D:\\WisdomDataSet\\基本误差.wisdom",
      sqlitePath: file,
    });

    const check = await openSqlite(file, true);
    const row = check.prepare("SELECT ID, SchemeName, SaveTime, DataPath FROM data_set").get() as {
      ID: string;
      SchemeName: string;
      SaveTime: string;
      DataPath: string;
    };
    check.close();
    expect(row).toEqual({
      ID: "abc123",
      SchemeName: "基本误差",
      SaveTime: "2026-12-03 17:19:08",
      DataPath: "D:\\WisdomDataSet\\基本误差.wisdom",
    });

    await expect(
      insertDataSet({
        dialect: "sqlite",
        table: "data_set",
        id: "abc123",
        schemeName: "基本误差",
        saveTime: "2026-12-03 17:19:08",
        dataPath: "D:\\WisdomDataSet\\基本误差.wisdom",
        sqlitePath: file,
      })
    ).rejects.toThrow(DATA_SET_DUPLICATE_MESSAGE);
  });

  it("does not create a missing sqlite file", async () => {
    const missing = path.join(os.tmpdir(), `missing-${Date.now()}.db3`);
    await expect(
      insertDataSet({
        dialect: "sqlite",
        table: "data_set",
        id: "abc123",
        schemeName: "基本误差",
        saveTime: "2026-12-03 17:19:08",
        dataPath: "C:\\a.wisdom",
        sqlitePath: missing,
      })
    ).rejects.toThrow(/找不到/);
    expect(fs.existsSync(missing)).toBe(false);
  });

  it("tests a sqlite connection without writing a row", async () => {
    const file = tempDb();
    const db = await openSqlite(file);
    db.exec("CREATE TABLE data_set (ID TEXT PRIMARY KEY)");
    db.close();

    await expect(
      testDataSetConnection({
        dialect: "sqlite",
        table: "Data_Set",
        sqlitePath: file,
      })
    ).resolves.toMatch(/已连接，表 Data_Set 存在/);

    await expect(
      testDataSetConnection({
        dialect: "sqlite",
        table: "missing_table",
        sqlitePath: file,
      })
    ).rejects.toThrow(/找不到表 missing_table/);

    const check = await openSqlite(file, true);
    expect(check.prepare("SELECT COUNT(*) AS n FROM data_set").get()).toEqual({ n: 0 });
    check.close();
  });

  it("does not create a sqlite file while testing a missing path", async () => {
    const missing = path.join(os.tmpdir(), `missing-connect-${Date.now()}.db3`);
    await expect(
      testDataSetConnection({
        dialect: "sqlite",
        table: "data_set",
        sqlitePath: missing,
      })
    ).rejects.toThrow(/找不到/);
    expect(fs.existsSync(missing)).toBe(false);
  });
});
