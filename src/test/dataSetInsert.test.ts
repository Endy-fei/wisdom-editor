import { describe, expect, it } from "vitest";
import {
  assertTableName,
  dataSetInsertSql,
  dataSetRowFromWisdom,
  renderDataSetInsert,
  resolveWisdomSaveTime,
  saveTimeFromWisdomName,
  type WisdomRoot,
} from "@wisdom/core";

function sample(name = "基本误差"): WisdomRoot {
  return {
    ID: "abc123",
    Scheme: { Name: name },
    MeterInfoList: [],
    CertificateCode: {},
    LastNum: 0,
    SchemeGroupList: [],
    ResultDetailList: [],
    TestItemList: [],
    MeterOtherInfoMap: {},
    Inspector: "",
    Verifier: "",
  };
}

const when = new Date(2026, 11, 3, 17, 19, 8);

describe("resolveWisdomSaveTime", () => {
  it("uses the timestamp embedded in a TestingApp file name", () => {
    expect(saveTimeFromWisdomName("D:\\WisdomDataSet\\基本误差_20261203171908.wisdom")).toBe(
      "2026-12-03 17:19:08"
    );
    expect(
      resolveWisdomSaveTime("D:\\WisdomDataSet\\基本误差_20261203171908.wisdom", Date.UTC(2020, 0, 1))
    ).toBe("2026-12-03 17:19:08");
  });

  it("uses the file modification time when the name has no stamp", () => {
    const modified = new Date(2026, 11, 3, 17, 19, 8).getTime();
    expect(resolveWisdomSaveTime("D:\\WisdomDataSet\\基本误差.wisdom", modified)).toBe(
      "2026-12-03 17:19:08"
    );
  });

  it("rejects an impossible stamp and falls back", () => {
    expect(saveTimeFromWisdomName("D:\\a_20261303171908.wisdom")).toBeUndefined();
    expect(resolveWisdomSaveTime("D:\\a_20261303171908.wisdom", null, when)).toBe(
      "2026-12-03 17:19:08"
    );
  });
});

describe("dataSetRowFromWisdom", () => {
  it("uses the wisdom id, scheme name, and file path", () => {
    const row = dataSetRowFromWisdom(sample(), "D:\\WisdomDataSet\\基本误差.wisdom", when);
    expect(row).toEqual({
      id: "abc123",
      schemeName: "基本误差",
      saveTime: "2026-12-03 17:19:08",
      dataPath: "D:\\WisdomDataSet\\基本误差.wisdom",
    });
  });

  it("rejects an empty id", () => {
    const data = sample();
    data.ID = "  ";
    expect(() => dataSetRowFromWisdom(data, "C:\\a.wisdom", when)).toThrow(/ID/);
  });
});

describe("renderDataSetInsert", () => {
  const row = dataSetRowFromWisdom(sample("O'Brien"), "D:\\data\\a.wisdom", when);

  it("quotes MySQL identifiers and escapes backslashes", () => {
    expect(renderDataSetInsert("mysql", "data_set", row)).toBe(
      "INSERT INTO `data_set` (`id`, `SchemeName`, `SaveTime`, `DataPath`) VALUES ('abc123', 'O\\'Brien', '2026-12-03 17:19:08', 'D:\\\\data\\\\a.wisdom');"
    );
  });

  it("quotes SQLite identifiers and keeps backslashes", () => {
    expect(renderDataSetInsert("sqlite", "data_set", row)).toBe(
      `INSERT INTO "data_set" ("ID", "SchemeName", "SaveTime", "DataPath") VALUES ('abc123', 'O''Brien', '2026-12-03 17:19:08', 'D:\\data\\a.wisdom');`
    );
  });

  it("rejects a table name that is not an identifier", () => {
    expect(() => assertTableName("data_set; drop")).toThrow(/表名/);
    expect(dataSetInsertSql("mysql", "data_set")).toContain("INSERT INTO `data_set`");
  });

  it("rejects a MySQL scheme name longer than 50 characters", () => {
    const longName = "测".repeat(51);
    const longRow = dataSetRowFromWisdom(sample(longName), "C:\\a.wisdom", when);
    expect(() => renderDataSetInsert("mysql", "data_set", longRow)).toThrow(/50/);
    expect(renderDataSetInsert("sqlite", "data_set", longRow)).toContain(longName);
  });
});
