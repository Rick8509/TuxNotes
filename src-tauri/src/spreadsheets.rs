//! Spreadsheets (Excel and OpenDocument) in the Files window, view only (b26): each sheet's
//! values as text, from cell A1. Formulas show the result saved in the file; formatting,
//! charts and pictures aren't shown. Hidden sheets aren't shown either, as in Excel.
//!
//! Only as much as the window can show is read: Excel files are read cell by cell and the
//! reading stops at the limits below, so a huge sheet doesn't fill the memory.

use std::fs::File;
use std::io::BufReader;
use std::path::Path;

use calamine::{
    Data, ExcelDateTime, OdsError, Reader, SheetType, SheetVisible, Sheets, XlsError, XlsbError,
    XlsxError, open_workbook_auto,
};
use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::files::{MAX_FILE_BYTES, OpenFiles, file_name, io_reason, modified_ms};

type CmdResult<T> = std::result::Result<T, String>;

/// Rows of a sheet sent to the window; the rest are left out (the window says so).
const MAX_ROWS: usize = 100_000;
/// Columns of a sheet sent to the window.
const MAX_COLUMNS: usize = 1_000;
/// Cells of all sheets together sent to the window.
const MAX_CELLS: usize = 2_000_000;

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Spreadsheet {
    pub id: String,
    pub path: String,
    pub name: String,
    pub size: u64,
    /// Last modified, Unix milliseconds.
    pub modified: i64,
    pub sheets: Vec<SheetCells>,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SheetCells {
    pub name: String,
    /// The values from cell A1, row by row; each row as long as its last value.
    pub rows: Vec<Vec<String>>,
    /// Rows and columns in the sheet, to the last value.
    pub total_rows: usize,
    pub total_columns: usize,
    /// Not everything is in `rows` (the sheet is too big).
    pub cut: bool,
}

/// A sheet's values, gathered cell by cell within the limits.
struct Grid {
    sheet: SheetCells,
    max_rows: usize,
    max_columns: usize,
}

impl Grid {
    fn new(name: &str, max_rows: usize, max_columns: usize) -> Self {
        Grid {
            sheet: SheetCells {
                name: name.to_string(),
                rows: Vec::new(),
                total_rows: 0,
                total_columns: 0,
                cut: false,
            },
            max_rows,
            max_columns,
        }
    }

    /// The sheet's size as the file states it (the last cell, counted from 0).
    fn size(&mut self, last: Option<(u32, u32)>) {
        if let Some((row, column)) = last {
            self.sheet.total_rows = self.sheet.total_rows.max(row as usize + 1);
            self.sheet.total_columns = self.sheet.total_columns.max(column as usize + 1);
        }
    }

    /// Put a value in its place. False: stop reading (cells come row by row, and this row is
    /// past the limit, or `budget` cells have been taken).
    fn put(&mut self, row: usize, column: usize, text: String, budget: &mut usize) -> bool {
        if text.is_empty() {
            return true;
        }
        self.size(Some((row as u32, column as u32)));
        if row >= self.max_rows || *budget == 0 {
            self.sheet.cut = true;
            return false;
        }
        if column >= self.max_columns {
            self.sheet.cut = true;
            return true;
        }
        let rows = &mut self.sheet.rows;
        if rows.len() <= row {
            rows.resize_with(row + 1, Vec::new);
        }
        let cells = &mut rows[row];
        if column < cells.len() {
            cells[column] = text;
            return true;
        }
        let added = column + 1 - cells.len();
        if added > *budget {
            self.sheet.cut = true;
            return false;
        }
        cells.resize(column, String::new());
        cells.push(text);
        *budget -= added;
        true
    }
}

/// A number as a spreadsheet shows it in a General cell: at most 15 significant digits, so
/// 0.1 + 0.2 shows as 0.3, and whole numbers without ".0".
pub fn number_text(value: f64) -> String {
    if !value.is_finite() {
        return value.to_string();
    }
    let rounded: f64 = format!("{value:.14e}").parse().unwrap_or(value);
    if rounded == rounded.trunc() && rounded.abs() < 1e15 {
        format!("{}", rounded as i64)
    } else {
        format!("{rounded}")
    }
}

/// A date (2026-12-08), time (18:30), both, or a duration ([h]:mm:ss formats, 36:00:00).
pub fn date_text(date: &ExcelDateTime) -> String {
    if date.is_duration() {
        let seconds = (date.as_f64() * 86_400.0).round() as i64;
        let sign = if seconds < 0 { "-" } else { "" };
        let s = seconds.abs();
        return format!("{sign}{}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60);
    }
    let (y, mo, d, h, mi, s, _) = date.to_ymd_hms_milli();
    let time = match s {
        0 => format!("{h:02}:{mi:02}"),
        _ => format!("{h:02}:{mi:02}:{s:02}"),
    };
    // Below 1: a time of day only.
    if date.as_f64().abs() < 1.0 {
        time
    } else if (h, mi, s) == (0, 0, 0) {
        format!("{y:04}-{mo:02}-{d:02}")
    } else {
        format!("{y:04}-{mo:02}-{d:02} {time}")
    }
}

/// A cell's value as text.
pub fn cell_text(value: &Data) -> String {
    match value {
        Data::Empty => String::new(),
        Data::String(s) | Data::DateTimeIso(s) | Data::DurationIso(s) => s.clone(),
        Data::Int(i) => i.to_string(),
        Data::Float(f) => number_text(*f),
        Data::Bool(b) => if *b { "TRUE" } else { "FALSE" }.to_string(),
        Data::Error(e) => e.to_string(),
        Data::DateTime(d) => date_text(d),
    }
}

/// One sheet's values, within the limits (`budget`: cells still allowed).
fn read_sheet(
    book: &mut Sheets<BufReader<File>>,
    name: &str,
    budget: &mut usize,
) -> Result<SheetCells, calamine::Error> {
    let mut grid = Grid::new(name, MAX_ROWS, MAX_COLUMNS);
    match book {
        // Read cell by cell, to stop at the limits.
        Sheets::Xlsx(book) => {
            let mut cells = book
                .worksheet_cells_reader(name)
                .map_err(calamine::Error::Xlsx)?;
            grid.size(Some(cells.dimensions().end));
            while let Some(cell) = cells.next_cell().map_err(calamine::Error::Xlsx)? {
                let (row, column) = cell.get_position();
                let text = cell_text(&Data::from(cell.get_value().clone()));
                if !grid.put(row as usize, column as usize, text, budget) {
                    break;
                }
            }
        }
        Sheets::Xlsb(book) => {
            let mut cells = book
                .worksheet_cells_reader(name)
                .map_err(calamine::Error::Xlsb)?;
            grid.size(Some(cells.dimensions().end));
            while let Some(cell) = cells.next_cell().map_err(calamine::Error::Xlsb)? {
                let (row, column) = cell.get_position();
                let text = cell_text(&Data::from(cell.get_value().clone()));
                if !grid.put(row as usize, column as usize, text, budget) {
                    break;
                }
            }
        }
        // Old Excel (.xls: at most 65,536 rows) and OpenDocument: the whole sheet at once.
        _ => {
            let range = book.worksheet_range(name)?;
            grid.size(range.end());
            let (top, left) = range.start().unwrap_or((0, 0));
            for (row, column, value) in range.used_cells() {
                let text = cell_text(value);
                if !grid.put(top as usize + row, left as usize + column, text, budget) {
                    break;
                }
            }
        }
    }
    Ok(grid.sheet)
}

/// A plain message for a spreadsheet that can't be read.
fn read_error(name: &str, e: &calamine::Error) -> String {
    let password = matches!(
        e,
        calamine::Error::Xlsx(XlsxError::Password)
            | calamine::Error::Xls(XlsError::Password)
            | calamine::Error::Xlsb(XlsbError::Password)
            | calamine::Error::Ods(OdsError::Password)
    );
    if password {
        format!("“{name}” is protected with a password, so TuxNotes can't show it.")
    } else {
        log::warn!("couldn't read the spreadsheet {name}: {e}");
        format!(
            "“{name}” couldn't be read as a spreadsheet. It may be damaged, or saved in a way TuxNotes doesn't know."
        )
    }
}

pub fn read(id: &str, path: &Path) -> CmdResult<Spreadsheet> {
    let name = file_name(path);
    let meta = std::fs::metadata(path)
        .map_err(|e| format!("Couldn't open “{name}”: {}", io_reason(&e)))?;
    if !meta.is_file() {
        return Err(format!("“{name}” isn't a file."));
    }
    if meta.len() > MAX_FILE_BYTES {
        return Err(format!(
            "“{name}” is too large to open ({:.0} MB). TuxNotes opens spreadsheets up to {} MB.",
            meta.len() as f64 / 1024.0 / 1024.0,
            MAX_FILE_BYTES / 1024 / 1024
        ));
    }
    let mut book = open_workbook_auto(path).map_err(|e| read_error(&name, &e))?;
    let worksheets: Vec<(String, bool)> = book
        .sheets_metadata()
        .iter()
        .filter(|s| s.typ == SheetType::WorkSheet)
        .map(|s| (s.name.clone(), s.visible == SheetVisible::Visible))
        .collect();
    // Hidden sheets stay hidden, unless all of them are.
    let any_visible = worksheets.iter().any(|(_, visible)| *visible);
    let mut budget = MAX_CELLS;
    let mut sheets = Vec::new();
    for (sheet, visible) in worksheets {
        if visible || !any_visible {
            sheets.push(
                read_sheet(&mut book, &sheet, &mut budget).map_err(|e| read_error(&name, &e))?,
            );
        }
    }
    Ok(Spreadsheet {
        id: id.to_string(),
        path: path.display().to_string(),
        name,
        size: meta.len(),
        modified: modified_ms(&meta),
        sheets,
    })
}

#[tauri::command]
pub async fn read_spreadsheet(app: AppHandle, id: String) -> CmdResult<Spreadsheet> {
    let path = app
        .state::<OpenFiles>()
        .path(&id)
        .ok_or_else(|| "That file isn't open.".to_string())?;
    tauri::async_runtime::spawn_blocking(move || read(&id, &path))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    /// A small Excel file: a "Budget" sheet with all kinds of values, an "Away" sheet whose
    /// values start at C3, and a hidden sheet.
    fn workbook(path: &Path) {
        let xml = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>"#;
        let ns = r#"xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main""#;
        let rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
        let sheet = |rows: &str| {
            format!(r#"{xml}<worksheet {ns}><sheetData>{rows}</sheetData></worksheet>"#)
        };
        let files = [
            (
                "[Content_Types].xml".to_string(),
                format!(
                    r#"{xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/></Types>"#
                ),
            ),
            (
                "_rels/.rels".into(),
                format!(
                    r#"{xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>"#
                ),
            ),
            (
                "xl/workbook.xml".into(),
                format!(
                    r#"{xml}<workbook {ns} xmlns:r="{rel}"><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/><sheet name="Secret" sheetId="2" state="hidden" r:id="rId2"/><sheet name="Away" sheetId="3" r:id="rId3"/></sheets></workbook>"#
                ),
            ),
            (
                "xl/_rels/workbook.xml.rels".into(),
                format!(
                    r#"{xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="{rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="{rel}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="{rel}/worksheet" Target="worksheets/sheet3.xml"/><Relationship Id="rId4" Type="{rel}/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rId5" Type="{rel}/styles" Target="styles.xml"/></Relationships>"#
                ),
            ),
            (
                "xl/sharedStrings.xml".into(),
                format!(
                    r#"{xml}<sst {ns} count="2" uniqueCount="2"><si><t>Item</t></si><si><t>Cost</t></si></sst>"#
                ),
            ),
            // Styles: 1 a date, 2 a time, 3 a duration.
            (
                "xl/styles.xml".into(),
                format!(
                    r#"{xml}<styleSheet {ns}><numFmts count="1"><numFmt numFmtId="164" formatCode="[h]:mm:ss"/></numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/><xf numFmtId="20" applyNumberFormat="1"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>"#
                ),
            ),
            (
                "xl/worksheets/sheet1.xml".into(),
                sheet(concat!(
                    r#"<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>"#,
                    r#"<row r="2"><c r="A2" t="inlineStr"><is><t>Rent</t></is></c><c r="B2"><v>15000</v></c></row>"#,
                    r#"<row r="3"><c r="A3" t="inlineStr"><is><t>Food</t></is></c><c r="B3"><v>0.30000000000000004</v></c></row>"#,
                    r#"<row r="4"><c r="A4" t="inlineStr"><is><t>Total</t></is></c><c r="B4"><f>SUM(B2:B3)</f><v>15000.3</v></c></row>"#,
                    r#"<row r="5"><c r="A5" t="b"><v>1</v></c><c r="B5" t="e"><v>#DIV/0!</v></c></row>"#,
                    r#"<row r="6"><c r="A6" s="1"><v>46364</v></c><c r="B6" s="1"><v>46364.5</v></c><c r="C6" s="2"><v>0.75</v></c><c r="D6" s="3"><v>1.5</v></c></row>"#,
                )),
            ),
            (
                "xl/worksheets/sheet2.xml".into(),
                sheet(r#"<row r="1"><c r="A1" t="inlineStr"><is><t>hidden</t></is></c></row>"#),
            ),
            (
                "xl/worksheets/sheet3.xml".into(),
                sheet(r#"<row r="3"><c r="C3" t="inlineStr"><is><t>far</t></is></c></row>"#),
            ),
        ];
        let mut zip = zip::ZipWriter::new(File::create(path).unwrap());
        for (name, content) in files {
            zip.start_file(name, zip::write::SimpleFileOptions::default())
                .unwrap();
            zip.write_all(content.as_bytes()).unwrap();
        }
        zip.finish().unwrap();
    }

    fn strings(rows: &[&[&str]]) -> Vec<Vec<String>> {
        rows.iter()
            .map(|r| r.iter().map(|s| s.to_string()).collect())
            .collect()
    }

    #[test]
    fn reads_the_values_of_visible_sheets_as_shown() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("Budget.xlsx");
        workbook(&path);
        let book = read("f1", &path).unwrap();
        assert_eq!(book.name, "Budget.xlsx");
        let names: Vec<&str> = book.sheets.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(names, ["Budget", "Away"], "the hidden sheet stays hidden");
        let budget = &book.sheets[0];
        assert_eq!(
            budget.rows,
            strings(&[
                &["Item", "Cost"],
                &["Rent", "15000"],
                &["Food", "0.3"],
                &["Total", "15000.3"],
                &["TRUE", "#DIV/0!"],
                &["2026-12-08", "2026-12-08 12:00", "18:00", "36:00:00"],
            ])
        );
        assert_eq!(
            (budget.total_rows, budget.total_columns, budget.cut),
            (6, 4, false)
        );
        // Values that start further down and right are where they are in the sheet.
        let away = &book.sheets[1];
        assert_eq!(away.rows, strings(&[&[], &[], &["", "", "far"]]));
        assert_eq!((away.total_rows, away.total_columns), (3, 3));
    }

    #[test]
    fn reads_opendocument_spreadsheets() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("plan.ods");
        let o = "urn:oasis:names:tc:opendocument:xmlns:";
        let cell = |kind: &str, value: &str| match kind {
            "float" => format!(
                r#"<table:table-cell office:value-type="float" office:value="{value}"><text:p>{value}</text:p></table:table-cell>"#
            ),
            "date" => format!(
                r#"<table:table-cell office:value-type="date" office:date-value="{value}"><text:p>{value}</text:p></table:table-cell>"#
            ),
            "skip" => r#"<table:table-cell table:number-columns-repeated="2"/>"#.to_string(),
            _ => format!(
                r#"<table:table-cell office:value-type="string"><text:p>{value}</text:p></table:table-cell>"#
            ),
        };
        let content = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="{o}office:1.0" xmlns:table="{o}table:1.0" xmlns:text="{o}text:1.0" office:version="1.2"><office:body><office:spreadsheet><table:table table:name="Plan"><table:table-row>{}{}</table:table-row><table:table-row>{}{}{}</table:table-row></table:table><table:table table:name="People"><table:table-row>{}{}</table:table-row></table:table></office:spreadsheet></office:body></office:document-content>"#,
            cell("string", "Task"),
            cell("string", "Hours"),
            cell("string", "Design"),
            cell("float", "12.5"),
            cell("date", "2026-12-08"),
            cell("skip", ""),
            cell("string", "Asha"),
        );
        let mut zip = zip::ZipWriter::new(File::create(&path).unwrap());
        let stored = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Stored);
        zip.start_file("mimetype", stored).unwrap();
        zip.write_all(b"application/vnd.oasis.opendocument.spreadsheet")
            .unwrap();
        zip.start_file("META-INF/manifest.xml", stored).unwrap();
        zip.write_all(format!(r#"<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="{o}manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>"#).as_bytes()).unwrap();
        zip.start_file("content.xml", stored).unwrap();
        zip.write_all(content.as_bytes()).unwrap();
        zip.finish().unwrap();

        let book = read("f1", &path).unwrap();
        let names: Vec<&str> = book.sheets.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(names, ["Plan", "People"]);
        assert_eq!(
            book.sheets[0].rows,
            strings(&[&["Task", "Hours"], &["Design", "12.5", "2026-12-08"]])
        );
        assert_eq!(book.sheets[1].rows, strings(&[&["", "", "Asha"]]));
    }

    #[test]
    fn says_plainly_what_it_cant_read() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("broken.xlsx");
        std::fs::write(&path, b"not a spreadsheet").unwrap();
        let e = read("f1", &path).unwrap_err();
        assert!(
            e.starts_with("“broken.xlsx” couldn't be read as a spreadsheet"),
            "{e}"
        );
        let e = read("f1", &dir.path().join("gone.xlsx")).unwrap_err();
        assert_eq!(e, "Couldn't open “gone.xlsx”: it no longer exists");
    }

    #[test]
    fn a_big_sheet_is_cut_at_the_limits() {
        let mut budget = 100;
        let mut grid = Grid::new("Big", 3, 2);
        grid.size(Some((9, 4)));
        assert!(grid.put(0, 0, "a".into(), &mut budget));
        assert!(grid.put(0, 5, "too far right".into(), &mut budget));
        assert!(grid.put(2, 1, "b".into(), &mut budget));
        assert!(!grid.put(3, 0, "too far down".into(), &mut budget));
        let sheet = grid.sheet;
        assert_eq!(sheet.rows, strings(&[&["a"], &[], &["", "b"]]));
        assert_eq!(
            (sheet.total_rows, sheet.total_columns, sheet.cut),
            (10, 6, true)
        );
        // All sheets together: no more cells than the budget.
        let mut budget = 3;
        let mut grid = Grid::new("Wide", 10, 10);
        assert!(grid.put(0, 1, "x".into(), &mut budget));
        assert!(!grid.put(0, 4, "y".into(), &mut budget));
        assert_eq!(grid.sheet.rows, strings(&[&["", "x"]]));
        assert!(grid.sheet.cut);
    }

    #[test]
    fn numbers_as_a_spreadsheet_shows_them() {
        assert_eq!(number_text(0.1 + 0.2), "0.3");
        assert_eq!(number_text(15000.0), "15000");
        assert_eq!(number_text(-2.5), "-2.5");
        assert_eq!(number_text(-0.0), "0");
        assert_eq!(number_text(1.0 / 3.0), "0.333333333333333");
        assert_eq!(number_text(1e20), "100000000000000000000");
        assert_eq!(number_text(0.000_001_5), "0.0000015");
    }
}
