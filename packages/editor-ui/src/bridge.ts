import type {
  DataSetConnectionTest,
  DataSetInsertRequest,
  SqlDialect,
  WisdomRoot,
  WisdomTemplates,
} from "@wisdom/core";

export type RecentItem = { path: string; name: string; exists?: boolean };

export type MergeFilePayload = {
  path: string;
  name: string;
  data: WisdomRoot;
};

export type DataSetBatchFile = {
  path: string;
  id: string;
  schemeName: string;
  error?: string;
  /** File last-write time, unix milliseconds. */
  modifiedMs?: number;
};

export type DataSetBatchInsertRequest = {
  dialect: SqlDialect;
  table: string;
  rows: { id: string; schemeName: string; dataPath: string; saveTime: string }[];
  sqlitePath?: string;
  mysql?: DataSetInsertRequest["mysql"];
};

export type DataSetBatchResult = {
  inserted: string[];
  skipped: { path: string; message: string }[];
};

export type HostMessage =
  | {
      type: "init";
      data: WisdomRoot;
      fileName: string;
      templates: WisdomTemplates;
      warnings?: string[];
      filePath?: string;
    }
  | { type: "saved" }
  | { type: "warning"; text: string }
  | { type: "welcome"; recent: RecentItem[]; missingPath?: string }
  | { type: "openMerge"; files?: MergeFilePayload[] }
  | { type: "mergeFilesAdded"; files: MergeFilePayload[] }
  | {
      type: "mergeProgress";
      text: string;
      current?: number;
      total?: number;
    }
  | { type: "mergeFilesPicked"; requestId: number; files: MergeFilePayload[] | null; error?: string }
  | {
      type: "mergeSaved";
      requestId: number;
      result: { path: string; name: string } | null;
      error?: string;
    }
  | { type: "dataSetInserted"; requestId: number; error?: string }
  | { type: "dataSetConnectionTested"; requestId: number; message?: string; error?: string }
  | { type: "sqliteFilePicked"; requestId: number; path: string | null; error?: string }
  | { type: "wisdomModifiedAt"; requestId: number; modifiedMs: number | null; error?: string }
  | { type: "openDataSetBatch"; files: DataSetBatchFile[] };

export type HostBridge = {
  ready(): void;
  commit(data: WisdomRoot): void;
  subscribe(handler: (msg: HostMessage) => void): () => void;
  openRecent?(path: string): void;
  openFile?(): void;
  removeRecent?(path: string): void;
  restoreRecent?(path: string): void;
  pickWisdomFiles?(): Promise<MergeFilePayload[] | null>;
  loadWisdomFiles?(paths: string[]): Promise<MergeFilePayload[] | null>;
  /** Desktop only: the merge overlay can accept dropped .wisdom files. */
  supportsMergeDrop?: boolean;
  saveMerged?(args: {
    data: WisdomRoot;
    defaultName: string;
    sourcePaths: string[];
  }): Promise<{ path: string; name: string } | null>;
  openMerged?(path: string): void;
  openMerge?(): void;
  closeMerge?(): void;
  setMergeSession?(active: boolean, basePath?: string): void;
  insertDataSet?(request: DataSetInsertRequest): Promise<void>;
  testDataSetConnection?(request: DataSetConnectionTest): Promise<string>;
  pickSqliteFile?(): Promise<string | null>;
  /** Last write time of a .wisdom file, unix milliseconds. */
  wisdomModifiedAt?(path: string): Promise<number | null>;
  /** Desktop only: choose .wisdom files and read their data_set fields. */
  pickDataSetFiles?(): Promise<DataSetBatchFile[] | null>;
  insertDataSetMany?(request: DataSetBatchInsertRequest): Promise<DataSetBatchResult>;
};
