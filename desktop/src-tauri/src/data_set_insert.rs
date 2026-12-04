use std::path::Path;
use std::time::Duration;

use mysql::prelude::Queryable;
use rusqlite::{params, Connection, OpenFlags};
use serde::{Deserialize, Serialize};

const DUPLICATE: &str = "主键已存在，这条数据集已经在表里";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysqlConnection {
    pub host: String,
    pub port: u16,
    pub user: String,
    pub password: String,
    pub database: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DataSetInsertRequest {
    pub dialect: String,
    pub table: String,
    pub id: String,
    pub scheme_name: String,
    pub save_time: String,
    pub data_path: String,
    pub sqlite_path: Option<String>,
    pub mysql: Option<MysqlConnection>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DataSetConnectionTest {
    pub dialect: String,
    pub table: String,
    pub sqlite_path: Option<String>,
    pub mysql: Option<MysqlConnection>,
}

fn assert_table_name(table: &str) -> Result<&str, String> {
    let name = table.trim();
    let mut chars = name.chars();
    let Some(first) = chars.next() else {
        return Err("表名只能包含字母、数字和下划线，且不能以数字开头".into());
    };
    if name.len() > 64 || !(first == '_' || first.is_ascii_alphabetic()) {
        return Err("表名只能包含字母、数字和下划线，且不能以数字开头".into());
    }
    if chars.any(|ch| !(ch == '_' || ch.is_ascii_alphanumeric())) {
        return Err("表名只能包含字母、数字和下划线，且不能以数字开头".into());
    }
    Ok(name)
}

fn quote_ident(dialect: &str, name: &str) -> String {
    if dialect == "mysql" {
        format!("`{}`", name.replace('`', "``"))
    } else {
        format!("\"{}\"", name.replace('"', "\"\""))
    }
}

fn insert_sql(dialect: &str, table: &str) -> Result<String, String> {
    let table = assert_table_name(table)?;
    let columns: &[&str] = if dialect == "mysql" {
        &["id", "SchemeName", "SaveTime", "DataPath"]
    } else {
        &["ID", "SchemeName", "SaveTime", "DataPath"]
    };
    let cols = columns
        .iter()
        .map(|column| quote_ident(dialect, column))
        .collect::<Vec<_>>()
        .join(", ");
    Ok(format!(
        "INSERT INTO {} ({}) VALUES (?, ?, ?, ?)",
        quote_ident(dialect, table),
        cols
    ))
}

fn assert_row(dialect: &str, request: &DataSetInsertRequest) -> Result<(), String> {
    if request.id.trim().is_empty() {
        return Err("数据集 ID 为空，无法写入".into());
    }
    if request.save_time.len() != 19 {
        return Err("保存时间格式应为 yyyy-MM-dd HH:mm:ss".into());
    }
    if request.data_path.trim().is_empty() {
        return Err("DataPath 为空".into());
    }
    if dialect == "mysql" {
        if request.id.chars().count() > 50 {
            return Err("ID 超过 MySQL data_set.id 的 50 个字符".into());
        }
        if request.scheme_name.chars().count() > 50 {
            return Err("方案名超过 MySQL data_set.SchemeName 的 50 个字符".into());
        }
    }
    Ok(())
}

fn is_duplicate(message: &str) -> bool {
    message.contains("Duplicate entry")
        || message.contains("UNIQUE constraint failed")
        || message.contains("constraint failed")
}

fn sqlite_file(sqlite_path: Option<&str>) -> Result<&Path, String> {
    let path = sqlite_path
        .map(str::trim)
        .filter(|path| !path.is_empty())
        .ok_or_else(|| "请指定 SQLite 数据库文件".to_string())?;
    let file = Path::new(path);
    if !file.is_file() {
        return Err("找不到 SQLite 数据库文件".into());
    }
    Ok(file)
}

fn open_mysql(mysql_conn: &MysqlConnection) -> Result<mysql::Conn, String> {
    let host = mysql_conn.host.trim();
    let user = mysql_conn.user.trim();
    let database = mysql_conn.database.trim();
    if host.is_empty() || user.is_empty() || database.is_empty() {
        return Err("请填写 MySQL 主机、用户和数据库名".into());
    }
    if mysql_conn.port == 0 {
        return Err("MySQL 端口无效".into());
    }
    let opts = mysql::OptsBuilder::new()
        .ip_or_hostname(Some(host))
        .tcp_port(mysql_conn.port)
        .user(Some(user))
        .pass(Some(mysql_conn.password.as_str()))
        .db_name(Some(database))
        .tcp_connect_timeout(Some(Duration::from_secs(8)));
    mysql::Conn::new(opts).map_err(|e| format!("连接 MySQL 失败：{e}"))
}

fn table_status(table: &str, found: bool) -> Result<String, String> {
    if found {
        Ok(format!("已连接，表 {table} 存在。"))
    } else {
        Err(format!("已连上数据库，但找不到表 {table}。"))
    }
}

fn insert_sqlite(request: &DataSetInsertRequest) -> Result<(), String> {
    let file = sqlite_file(request.sqlite_path.as_deref())?;
    let sql = insert_sql("sqlite", &request.table)?;
    let conn = Connection::open(file).map_err(|e| format!("打开 SQLite 失败：{e}"))?;
    conn.execute(
        &sql,
        params![
            request.id,
            request.scheme_name,
            request.save_time,
            request.data_path
        ],
    )
    .map_err(|e| {
        let text = e.to_string();
        if is_duplicate(&text) {
            DUPLICATE.to_string()
        } else {
            format!("写入失败：{text}")
        }
    })?;
    Ok(())
}

fn insert_mysql(request: &DataSetInsertRequest) -> Result<(), String> {
    let mysql_conn = request
        .mysql
        .as_ref()
        .ok_or_else(|| "请填写 MySQL 连接".to_string())?;
    let sql = insert_sql("mysql", &request.table)?;
    let mut conn = open_mysql(mysql_conn)?;
    conn.exec_drop(
        sql,
        (
            &request.id,
            &request.scheme_name,
            &request.save_time,
            &request.data_path,
        ),
    )
    .map_err(|e| {
        let text = e.to_string();
        if is_duplicate(&text) {
            DUPLICATE.to_string()
        } else {
            format!("写入失败：{text}")
        }
    })?;
    Ok(())
}

fn test_sqlite(request: &DataSetConnectionTest) -> Result<String, String> {
    let table = assert_table_name(&request.table)?;
    let file = sqlite_file(request.sqlite_path.as_deref())?;
    let conn = Connection::open_with_flags(file, OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(|e| format!("打开 SQLite 失败：{e}"))?;
    let count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1 COLLATE NOCASE",
            [table],
            |row| row.get(0),
        )
        .map_err(|e| format!("连接失败：{e}"))?;
    table_status(table, count > 0)
}

fn test_mysql(request: &DataSetConnectionTest) -> Result<String, String> {
    let table = assert_table_name(&request.table)?;
    let mysql_conn = request
        .mysql
        .as_ref()
        .ok_or_else(|| "请填写 MySQL 连接".to_string())?;
    let mut conn = open_mysql(mysql_conn)?;
    let row: Option<(i64,)> = conn
        .exec_first(
            "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND LOWER(table_name) = LOWER(?)",
            (table,),
        )
        .map_err(|e| format!("连接失败：{e}"))?;
    table_status(table, row.map(|value| value.0).unwrap_or(0) > 0)
}

#[tauri::command]
pub fn test_data_set_connection(request: DataSetConnectionTest) -> Result<String, String> {
    match request.dialect.as_str() {
        "sqlite" => test_sqlite(&request),
        "mysql" => test_mysql(&request),
        _ => Err("不支持的数据库类型".into()),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreparedDataSetFile {
    pub path: String,
    pub id: String,
    pub scheme_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub modified_ms: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DataSetManyRow {
    pub id: String,
    pub scheme_name: String,
    pub save_time: String,
    pub data_path: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DataSetManyRequest {
    pub dialect: String,
    pub table: String,
    pub rows: Vec<DataSetManyRow>,
    pub sqlite_path: Option<String>,
    pub mysql: Option<MysqlConnection>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataSetSkip {
    pub path: String,
    pub message: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataSetManyResult {
    pub inserted: Vec<String>,
    pub skipped: Vec<DataSetSkip>,
}

fn path_key(path: &str) -> String {
    let normalized = path.replace('/', "\\");
    if cfg!(windows) {
        normalized.to_lowercase()
    } else {
        normalized
    }
}

fn scheme_name_of(data: &serde_json::Value) -> String {
    data.get("Scheme")
        .and_then(|scheme| scheme.get("Name"))
        .and_then(|name| name.as_str())
        .unwrap_or("")
        .to_string()
}

fn modified_ms(path: &Path) -> Option<i64> {
    let modified = path.metadata().ok()?.modified().ok()?;
    let millis = modified
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?
        .as_millis();
    i64::try_from(millis).ok()
}

fn prepare_one(path: &str) -> PreparedDataSetFile {
    let file = Path::new(path);
    let modified = modified_ms(file);
    let failed = |message: String| PreparedDataSetFile {
        path: path.to_string(),
        id: String::new(),
        scheme_name: String::new(),
        modified_ms: modified,
        error: Some(message),
    };
    if !file.is_file() {
        return failed("找不到文件".into());
    }
    let data = match crate::wisdom_io::read_wisdom(file) {
        Ok((data, _)) => data,
        Err(error) => return failed(error),
    };
    let id = data
        .get("ID")
        .and_then(|value| value.as_str())
        .unwrap_or("")
        .trim()
        .to_string();
    if id.is_empty() {
        return failed("数据集 ID 为空，无法写入".into());
    }
    PreparedDataSetFile {
        path: path.to_string(),
        id,
        scheme_name: scheme_name_of(&data),
        modified_ms: modified,
        error: None,
    }
}

#[tauri::command]
pub fn wisdom_file_modified_ms(path: String) -> Option<i64> {
    modified_ms(Path::new(path.trim()))
}

#[tauri::command]
pub fn prepare_data_set_files(paths: Vec<String>) -> Vec<PreparedDataSetFile> {
    let mut seen = std::collections::HashSet::new();
    let mut files = Vec::new();
    for path in paths {
        let key = path_key(path.trim());
        if key.is_empty() || !seen.insert(key) {
            continue;
        }
        files.push(prepare_one(path.trim()));
    }
    files
}

fn skip(path: &str, message: impl Into<String>) -> DataSetSkip {
    DataSetSkip {
        path: path.to_string(),
        message: message.into(),
    }
}

fn row_request(request: &DataSetManyRequest, row: &DataSetManyRow) -> DataSetInsertRequest {
    DataSetInsertRequest {
        dialect: request.dialect.clone(),
        table: request.table.clone(),
        id: row.id.clone(),
        scheme_name: row.scheme_name.clone(),
        save_time: row.save_time.clone(),
        data_path: row.data_path.clone(),
        sqlite_path: request.sqlite_path.clone(),
        mysql: None,
    }
}

fn insert_many_sqlite(request: &DataSetManyRequest) -> Result<DataSetManyResult, String> {
    let file = sqlite_file(request.sqlite_path.as_deref())?;
    let sql = insert_sql("sqlite", &request.table)?;
    let conn = Connection::open(file).map_err(|e| format!("打开 SQLite 失败：{e}"))?;
    let mut inserted = Vec::new();
    let mut skipped = Vec::new();
    for row in &request.rows {
        let single = row_request(request, row);
        if let Err(error) = assert_row("sqlite", &single) {
            skipped.push(skip(&row.data_path, error));
            continue;
        }
        match conn.execute(
            &sql,
            params![row.id, row.scheme_name, row.save_time, row.data_path],
        ) {
            Ok(changes) if changes == 1 => inserted.push(row.data_path.clone()),
            Ok(_) => skipped.push(skip(&row.data_path, "没有写入任何行")),
            Err(error) => {
                let text = error.to_string();
                let message = if is_duplicate(&text) {
                    DUPLICATE.to_string()
                } else {
                    format!("写入失败：{text}")
                };
                skipped.push(skip(&row.data_path, message));
            }
        }
    }
    Ok(DataSetManyResult { inserted, skipped })
}

fn insert_many_mysql(request: &DataSetManyRequest) -> Result<DataSetManyResult, String> {
    let mysql_conn = request
        .mysql
        .as_ref()
        .ok_or_else(|| "请填写 MySQL 连接".to_string())?;
    let sql = insert_sql("mysql", &request.table)?;
    let mut conn = open_mysql(mysql_conn)?;
    let mut inserted = Vec::new();
    let mut skipped = Vec::new();
    for row in &request.rows {
        let single = row_request(request, row);
        if let Err(error) = assert_row("mysql", &single) {
            skipped.push(skip(&row.data_path, error));
            continue;
        }
        match conn.exec_drop(
            &sql,
            (&row.id, &row.scheme_name, &row.save_time, &row.data_path),
        ) {
            Ok(()) => inserted.push(row.data_path.clone()),
            Err(error) => {
                let text = error.to_string();
                let message = if is_duplicate(&text) {
                    DUPLICATE.to_string()
                } else {
                    format!("写入失败：{text}")
                };
                skipped.push(skip(&row.data_path, message));
            }
        }
    }
    Ok(DataSetManyResult { inserted, skipped })
}

#[tauri::command]
pub fn insert_data_set_many(request: DataSetManyRequest) -> Result<DataSetManyResult, String> {
    if request.rows.is_empty() {
        return Err("没有可以写入的文件".into());
    }
    match request.dialect.as_str() {
        "sqlite" => insert_many_sqlite(&request),
        "mysql" => insert_many_mysql(&request),
        _ => Err("不支持的数据库类型".into()),
    }
}

#[tauri::command]
pub fn insert_data_set(request: DataSetInsertRequest) -> Result<(), String> {
    let dialect = request.dialect.as_str();
    assert_row(dialect, &request)?;
    match dialect {
        "sqlite" => insert_sqlite(&request),
        "mysql" => insert_mysql(&request),
        _ => Err("不支持的数据库类型".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sqlite_insert_roundtrip() {
        let path = std::env::temp_dir().join(format!(
            "wisdom-data-set-{}-{}.db3",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(
            r#"CREATE TABLE data_set (
                ID NVARCHAR(255) NOT NULL,
                SchemeName NVARCHAR(255),
                SaveTime DATETIME NOT NULL,
                DataPath NVARCHAR(255),
                PRIMARY KEY (ID)
            )"#,
        )
        .unwrap();
        drop(conn);

        let request = DataSetInsertRequest {
            dialect: "sqlite".into(),
            table: "data_set".into(),
            id: "abc123".into(),
            scheme_name: "基本误差".into(),
            save_time: "2026-12-03 17:19:08".into(),
            data_path: "D:\\WisdomDataSet\\基本误差.wisdom".into(),
            sqlite_path: Some(path.to_string_lossy().into()),
            mysql: None,
        };
        insert_data_set(request).unwrap();

        let conn = Connection::open(&path).unwrap();
        let row: (String, String, String, String) = conn
            .query_row(
                "SELECT ID, SchemeName, SaveTime, DataPath FROM data_set",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .unwrap();
        assert_eq!(
            row,
            (
                "abc123".into(),
                "基本误差".into(),
                "2026-12-03 17:19:08".into(),
                "D:\\WisdomDataSet\\基本误差.wisdom".into()
            )
        );
        let again = DataSetInsertRequest {
            dialect: "sqlite".into(),
            table: "data_set".into(),
            id: "abc123".into(),
            scheme_name: "基本误差".into(),
            save_time: "2026-12-03 17:19:08".into(),
            data_path: "D:\\a.wisdom".into(),
            sqlite_path: Some(path.to_string_lossy().into()),
            mysql: None,
        };
        let err = insert_data_set(again).unwrap_err();
        assert_eq!(err, DUPLICATE);
        drop(conn);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn missing_sqlite_file_is_not_created() {
        let path = std::env::temp_dir().join(format!(
            "wisdom-missing-{}-{}.db3",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let err = insert_data_set(DataSetInsertRequest {
            dialect: "sqlite".into(),
            table: "data_set".into(),
            id: "abc123".into(),
            scheme_name: "基本误差".into(),
            save_time: "2026-12-03 17:19:08".into(),
            data_path: "C:\\a.wisdom".into(),
            sqlite_path: Some(path.to_string_lossy().into()),
            mysql: None,
        })
        .unwrap_err();
        assert!(err.contains("找不到"));
        assert!(!path.exists());
    }

    #[test]
    fn sqlite_connection_reports_table() {
        let path = std::env::temp_dir().join(format!(
            "wisdom-connect-{}-{}.db3",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch("CREATE TABLE data_set (ID TEXT PRIMARY KEY)")
            .unwrap();
        drop(conn);

        let ok = test_data_set_connection(DataSetConnectionTest {
            dialect: "sqlite".into(),
            table: "DATA_SET".into(),
            sqlite_path: Some(path.to_string_lossy().into()),
            mysql: None,
        })
        .unwrap();
        assert!(ok.contains("DATA_SET"));
        assert!(ok.contains("存在"));

        let missing = test_data_set_connection(DataSetConnectionTest {
            dialect: "sqlite".into(),
            table: "other_table".into(),
            sqlite_path: Some(path.to_string_lossy().into()),
            mysql: None,
        })
        .unwrap_err();
        assert!(missing.contains("找不到表"));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn sqlite_batch_skips_duplicate_and_empty_id() {
        let path = std::env::temp_dir().join(format!(
            "wisdom-batch-{}-{}.db3",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(
            r#"CREATE TABLE data_set (
                ID NVARCHAR(255) NOT NULL PRIMARY KEY,
                SchemeName NVARCHAR(255),
                SaveTime DATETIME NOT NULL,
                DataPath NVARCHAR(255)
            )"#,
        )
        .unwrap();
        drop(conn);

        insert_data_set(DataSetInsertRequest {
            dialect: "sqlite".into(),
            table: "data_set".into(),
            id: "keep".into(),
            scheme_name: "方案".into(),
            save_time: "2026-12-03 17:19:08".into(),
            data_path: "D:\\keep.wisdom".into(),
            sqlite_path: Some(path.to_string_lossy().into()),
            mysql: None,
        })
        .unwrap();

        let result = insert_data_set_many(DataSetManyRequest {
            dialect: "sqlite".into(),
            table: "data_set".into(),
            sqlite_path: Some(path.to_string_lossy().into()),
            mysql: None,
            rows: vec![
                DataSetManyRow {
                    id: "new-a".into(),
                    scheme_name: "方案".into(),
                    save_time: "2026-12-01 08:00:00".into(),
                    data_path: "D:\\a.wisdom".into(),
                },
                DataSetManyRow {
                    id: "keep".into(),
                    scheme_name: "方案".into(),
                    save_time: "2026-12-03 17:19:08".into(),
                    data_path: "D:\\keep-again.wisdom".into(),
                },
                DataSetManyRow {
                    id: "  ".into(),
                    scheme_name: "方案".into(),
                    save_time: "2026-12-03 17:19:08".into(),
                    data_path: "D:\\empty.wisdom".into(),
                },
            ],
        })
        .unwrap();
        assert_eq!(result.inserted, vec!["D:\\a.wisdom".to_string()]);
        assert_eq!(result.skipped.len(), 2);
        assert_eq!(result.skipped[0].message, DUPLICATE);
        assert!(result.skipped[1].message.contains("ID"));

        let conn = Connection::open(&path).unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM data_set", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 2);
        let saved: String = conn
            .query_row(
                "SELECT SaveTime FROM data_set WHERE ID = 'new-a'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(saved, "2026-12-01 08:00:00");
        drop(conn);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn prepare_reads_id_and_reports_bad_files() {
        let dir = std::env::temp_dir().join(format!(
            "wisdom-prep-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let good = dir.join("基本误差.wisdom");
        crate::wisdom_io::write_wisdom(
            &good,
            &serde_json::json!({
                "ID": "abc123",
                "Scheme": { "Name": "基本误差" }
            }),
        )
        .unwrap();
        let bad = dir.join("bad.wisdom");
        std::fs::write(&bad, b"not gzip").unwrap();
        let good_path = good.to_string_lossy().to_string();
        let files = prepare_data_set_files(vec![
            good_path.clone(),
            good_path,
            bad.to_string_lossy().to_string(),
        ]);
        assert_eq!(files.len(), 2);
        assert_eq!(files[0].id, "abc123");
        assert_eq!(files[0].scheme_name, "基本误差");
        assert!(files[0].error.is_none());
        assert!(files[1].error.as_deref().unwrap().contains("无法"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
