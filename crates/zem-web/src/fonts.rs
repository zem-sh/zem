//! System fonts as a host duty for the web client.
//!
//! The terminal pane draws glyphs with its own GPU renderer, so it needs the
//! font bytes, not a CSS family name. Browsers get those through the Local Font
//! Access API (`navigator.queryLocalFonts`), which is Chromium-only — under
//! WebKit (the desktop shell) that API is absent and every system fallback the
//! terminal is configured with resolves to nothing.
//!
//! The host runs on the same machine as the fonts and can read them directly.
//! [`FontCache`] scans the OS font directories once, parses each face's `name`
//! table (including collections), and resolves the terminal's matcher lists to
//! a font file the client can fetch as bytes.
//!
//! Matching mirrors the client's `tryLoadLocalFontBuffer` (same matcher
//! semantics and style scoring) so a font picked through the host is the same
//! face the browser API would have picked.

use std::collections::BTreeSet;
use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

const FONT_EXTENSIONS: [&str; 4] = ["ttf", "otf", "ttc", "otc"];
/// Deep enough for downloaded macOS font assets, shallow enough to never chase
/// an unrelated directory tree.
const MAX_SUBDIR_DEPTH: usize = 5;
/// A guard against a pathological font directory: the OS ships a few hundred
/// files, not tens of thousands.
const MAX_FONT_FILES: usize = 20_000;
const MAX_NAME_TABLE_BYTES: usize = 4 * 1024 * 1024;

const TTCF: u32 = u32::from_be_bytes(*b"ttcf");
const OTTO: u32 = u32::from_be_bytes(*b"OTTO");
const TRUE: u32 = u32::from_be_bytes(*b"true");
const TYP1: u32 = u32::from_be_bytes(*b"typ1");
const SFNT_TRUETYPE: u32 = 0x0001_0000;

/// A resolved font file ready to be served.
#[derive(Debug, Clone)]
pub struct FontFile {
    pub bytes: Vec<u8>,
    pub content_type: &'static str,
    pub path: PathBuf,
}

/// The normalized style properties of a font label or matcher list, matching
/// the client's `detectStyleHint`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct StyleHint {
    bold: bool,
    italic: bool,
    regular: bool,
    weight: u16,
}

fn detect_style_hint(text: &str) -> StyleHint {
    let lower = text.to_ascii_lowercase();
    let tokens: Vec<&str> = lower
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|token| !token.is_empty())
        .collect();
    let has = |word: &str| tokens.iter().any(|token| *token == word);
    let pair = |first: &str, second: &str| {
        tokens
            .windows(2)
            .any(|window| window[0] == first && window[1] == second)
    };
    let weight = if has("thin") || has("hairline") {
        100
    } else if has("extralight")
        || has("ultralight")
        || pair("extra", "light")
        || pair("ultra", "light")
    {
        200
    } else if has("light") {
        300
    } else if has("medium") {
        500
    } else if has("semibold") || has("demibold") || pair("semi", "bold") || pair("demi", "bold") {
        600
    } else if has("bold") {
        700
    } else if has("extrabold") || has("ultrabold") || pair("extra", "bold") || pair("ultra", "bold")
    {
        800
    } else if has("black") || has("heavy") {
        900
    } else {
        400
    };
    let bold = has("bold")
        || has("semibold")
        || has("demibold")
        || has("extrabold")
        || has("ultrabold")
        || has("black")
        || has("heavy")
        || pair("semi", "bold")
        || pair("demi", "bold")
        || pair("extra", "bold")
        || pair("ultra", "bold");
    let italic = has("italic") || has("oblique");
    let regular = has("regular") || has("book") || has("roman") || has("normal");
    StyleHint {
        bold,
        italic,
        regular,
        weight,
    }
}

#[derive(Debug, Clone)]
struct NameEntry {
    platform: u16,
    language: u16,
    name_id: u16,
    value: String,
}

#[derive(Debug)]
struct FaceRecord {
    path: PathBuf,
    family: String,
    /// Lowercased family/full/postscript names, the searchable string.
    search_name: String,
    hint: StyleHint,
}

#[derive(Debug)]
struct Catalog {
    faces: Vec<FaceRecord>,
    families: Vec<String>,
}

/// System-font index for one host process.
///
/// Cloning shares the catalog, so every request handler sees one scan.
#[derive(Clone)]
pub struct FontCache {
    dirs: Vec<PathBuf>,
    catalog: Arc<Mutex<Option<Arc<Catalog>>>>,
}

impl std::fmt::Debug for FontCache {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("FontCache")
            .field("dirs", &self.dirs)
            .finish()
    }
}

impl FontCache {
    /// A cache over `dirs`; directories that do not exist are ignored.
    pub fn new(mut dirs: Vec<PathBuf>) -> Self {
        dirs.retain(|dir| dir.is_dir());
        dirs.sort();
        dirs.dedup();
        Self {
            dirs,
            catalog: Arc::new(Mutex::new(None)),
        }
    }

    /// The fonts installed on this machine.
    pub fn system() -> Self {
        Self::new(system_font_dirs())
    }

    fn catalog(&self) -> Arc<Catalog> {
        let mut slot = self
            .catalog
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(catalog) = slot.as_ref() {
            return Arc::clone(catalog);
        }
        let catalog = Arc::new(Catalog::scan(&self.dirs));
        *slot = Some(Arc::clone(&catalog));
        catalog
    }

    /// Installed font family names, unique case-insensitively and sorted for
    /// the Local Font picker.
    pub fn families(&self) -> Vec<String> {
        self.catalog().families.clone()
    }

    /// The bytes of the best installed face matching one of `matchers`, or
    /// `None` when no installed face matches.
    ///
    /// Matching is the same substring and style-scoring rule the client applies
    /// to `queryLocalFonts` results, so a matcher list resolves to the face it
    /// would have resolved to there.
    pub fn resolve(&self, matchers: &[String]) -> Option<FontFile> {
        let matchers = normalize_matchers(matchers);
        if matchers.is_empty() {
            return None;
        }
        let source_hint = detect_style_hint(&matchers.join(" "));
        let catalog = self.catalog();

        let mut best: Option<(&FaceRecord, f64)> = None;
        for face in &catalog.faces {
            if !matchers
                .iter()
                .any(|matcher| face.search_name.contains(matcher))
            {
                continue;
            }
            let score = score_face(face, &matchers, &source_hint);
            if best.is_none_or(|(_, best_score)| score > best_score) {
                best = Some((face, score));
            }
        }
        let (face, _) = best?;
        let bytes = fs::read(&face.path).ok()?;
        Some(FontFile {
            bytes,
            content_type: content_type_for(&face.path),
            path: face.path.clone(),
        })
    }
}

fn normalize_matchers(matchers: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    for matcher in matchers {
        let next = matcher.trim().to_lowercase();
        if !next.is_empty() {
            out.push(next);
        }
    }
    out
}

fn score_face(face: &FaceRecord, matchers: &[String], source: &StyleHint) -> f64 {
    let hint = &face.hint;
    let mut score = 0.0_f64;
    for matcher in matchers {
        if face.search_name.contains(matcher) {
            score += 8.0;
        }
    }
    if source.bold || source.italic {
        score += if source.bold == hint.bold {
            40.0
        } else {
            -40.0
        };
        score += if source.italic == hint.italic {
            40.0
        } else {
            -40.0
        };
    } else {
        score += if !hint.bold && !hint.italic {
            60.0
        } else {
            -30.0
        };
    }
    let target_weight = if source.bold { 700 } else { 400 };
    score -= (f64::from(hint.weight) - f64::from(target_weight)).abs() * 0.25;
    if !source.bold && hint.weight == 400 {
        score += 12.0;
    }
    if !source.bold && hint.weight < 350 {
        score -= 12.0;
    }
    if !source.bold && hint.weight > 650 {
        score -= 8.0;
    }
    if source.regular && !hint.bold && !hint.italic {
        score += 20.0;
    }
    score
}

impl Catalog {
    fn scan(dirs: &[PathBuf]) -> Self {
        let mut files = Vec::new();
        for dir in dirs {
            collect_font_files(dir, 0, &mut files);
        }
        files.sort();
        files.dedup();

        let mut faces = Vec::new();
        let mut seen_families = BTreeSet::new();
        let mut families = Vec::new();
        for path in files {
            for face in read_faces(&path) {
                let key = face.family.to_lowercase();
                if !key.is_empty() && seen_families.insert(key) {
                    families.push(face.family.clone());
                }
                faces.push(face);
            }
        }
        families.sort_by_key(|family| family.to_lowercase());
        Self { faces, families }
    }
}

fn collect_font_files(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth > MAX_SUBDIR_DEPTH || out.len() >= MAX_FONT_FILES {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut paths: Vec<PathBuf> = entries.flatten().map(|entry| entry.path()).collect();
    paths.sort();
    for path in paths {
        if out.len() >= MAX_FONT_FILES {
            return;
        }
        // Symlinks are skipped: a font directory is not expected to link into
        // unrelated trees, and not following them keeps the walk finite.
        let Ok(metadata) = fs::symlink_metadata(&path) else {
            continue;
        };
        if metadata.is_dir() {
            collect_font_files(&path, depth + 1, out);
        } else if metadata.is_file() && is_font_file(&path) {
            out.push(path);
        }
    }
}

fn is_font_file(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            let extension = extension.to_ascii_lowercase();
            FONT_EXTENSIONS.contains(&extension.as_str())
        })
}

fn content_type_for(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|extension| extension.to_str())
        .map(str::to_ascii_lowercase)
        .as_deref()
    {
        Some("otf") => "font/otf",
        Some("ttc") | Some("otc") => "font/collection",
        _ => "font/ttf",
    }
}

fn read_faces(path: &Path) -> Vec<FaceRecord> {
    let Ok(mut file) = File::open(path) else {
        return Vec::new();
    };
    let Ok(offsets) = face_offsets(&mut file) else {
        return Vec::new();
    };
    let mut records = Vec::new();
    for offset in offsets {
        let Some(names) = read_face_names(&mut file, offset) else {
            continue;
        };
        if let Some(record) = build_face_record(path, &names) {
            records.push(record);
        }
    }
    records
}

fn face_offsets(file: &mut File) -> io::Result<Vec<u64>> {
    let mut header = [0u8; 12];
    file.read_exact(&mut header)?;
    let tag = u32::from_be_bytes([header[0], header[1], header[2], header[3]]);
    if tag == TTCF {
        let count = u32::from_be_bytes([header[8], header[9], header[10], header[11]]) as usize;
        if count == 0 || count > 4096 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "font collection has an implausible face count",
            ));
        }
        let mut table = vec![0u8; count * 4];
        file.read_exact(&mut table)?;
        let mut offsets = Vec::with_capacity(count);
        for index in 0..count {
            offsets.push(read_u32(&table, index * 4) as u64);
        }
        return Ok(offsets);
    }
    if tag == SFNT_TRUETYPE || tag == OTTO || tag == TRUE || tag == TYP1 {
        return Ok(vec![0]);
    }
    Ok(Vec::new())
}

fn read_exact_at(file: &mut File, offset: u64, buf: &mut [u8]) -> Option<()> {
    file.seek(SeekFrom::Start(offset)).ok()?;
    file.read_exact(buf).ok()?;
    Some(())
}

fn read_u16(bytes: &[u8], at: usize) -> u16 {
    u16::from_be_bytes([bytes[at], bytes[at + 1]])
}

fn read_u32(bytes: &[u8], at: usize) -> u32 {
    u32::from_be_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]])
}

fn read_face_names(file: &mut File, face_offset: u64) -> Option<Vec<NameEntry>> {
    let mut header = [0u8; 12];
    read_exact_at(file, face_offset, &mut header)?;
    let num_tables = read_u16(&header, 4) as usize;
    if num_tables == 0 || num_tables > 512 {
        return None;
    }
    let mut directory = vec![0u8; num_tables * 16];
    read_exact_at(file, face_offset + 12, &mut directory)?;
    let mut name_table = None;
    for index in 0..num_tables {
        let base = index * 16;
        if &directory[base..base + 4] == b"name" {
            let offset = read_u32(&directory, base + 8) as u64;
            let length = read_u32(&directory, base + 12) as usize;
            name_table = Some((offset, length));
            break;
        }
    }
    let (offset, length) = name_table?;
    if length < 6 || length > MAX_NAME_TABLE_BYTES {
        return None;
    }
    let mut table = vec![0u8; length];
    read_exact_at(file, offset, &mut table)?;
    parse_name_table(&table)
}

fn parse_name_table(table: &[u8]) -> Option<Vec<NameEntry>> {
    let count = read_u16(table, 2) as usize;
    if 6 + count * 12 > table.len() {
        return None;
    }
    let string_offset = read_u16(table, 4) as usize;
    let mut entries = Vec::new();
    for index in 0..count {
        let base = 6 + index * 12;
        let platform = read_u16(table, base);
        let encoding = read_u16(table, base + 2);
        let language = read_u16(table, base + 4);
        let name_id = read_u16(table, base + 6);
        if !matches!(name_id, 1 | 2 | 4 | 6 | 16 | 17) {
            continue;
        }
        let length = read_u16(table, base + 8) as usize;
        let offset = read_u16(table, base + 10) as usize;
        let start = string_offset.checked_add(offset)?;
        let end = start.checked_add(length)?;
        let bytes = table.get(start..end)?;
        let value = decode_name(platform, encoding, bytes);
        if !value.is_empty() {
            entries.push(NameEntry {
                platform,
                language,
                name_id,
                value,
            });
        }
    }
    Some(entries)
}

fn decode_name(platform: u16, _encoding: u16, bytes: &[u8]) -> String {
    if platform == 0 || platform == 3 {
        let units: Vec<u16> = bytes
            .chunks_exact(2)
            .map(|chunk| u16::from_be_bytes([chunk[0], chunk[1]]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    if platform == 1 {
        // MacRoman: ASCII names are identical; high bytes only appear in
        // localized names, which matchers never name.
        return bytes
            .iter()
            .map(|&byte| {
                if byte < 0x80 {
                    byte as char
                } else {
                    '\u{fffd}'
                }
            })
            .collect();
    }
    String::new()
}

fn pick_name(entries: &[NameEntry], name_id: u16) -> String {
    entries
        .iter()
        .filter(|entry| entry.name_id == name_id)
        .min_by_key(|entry| match (entry.platform, entry.language) {
            (3, 0x0409) => 0,
            (3, _) => 1,
            (0, _) => 2,
            (1, 0) => 3,
            _ => 4,
        })
        .map(|entry| entry.value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_default()
}

fn build_face_record(path: &Path, entries: &[NameEntry]) -> Option<FaceRecord> {
    let family_legacy = pick_name(entries, 1);
    let typographic_family = pick_name(entries, 16);
    let family = if typographic_family.is_empty() {
        family_legacy.clone()
    } else {
        typographic_family
    };
    let subfamily_legacy = pick_name(entries, 2);
    let typographic_subfamily = pick_name(entries, 17);
    let subfamily = if typographic_subfamily.is_empty() {
        subfamily_legacy
    } else {
        typographic_subfamily
    };
    let mut full_name = pick_name(entries, 4);
    if full_name.is_empty() {
        full_name = format!("{} {}", family, subfamily).trim().to_string();
    }
    let postscript = pick_name(entries, 6);
    if family.is_empty() && full_name.is_empty() && postscript.is_empty() {
        return None;
    }
    let family = if family.is_empty() {
        if full_name.is_empty() {
            postscript.clone()
        } else {
            full_name.clone()
        }
    } else {
        family
    };
    let search_name = format!("{family} {family_legacy} {full_name} {postscript}").to_lowercase();
    let hint_name = format!("{search_name} {subfamily}").to_lowercase();
    let hint = detect_style_hint(&hint_name);
    Some(FaceRecord {
        path: path.to_path_buf(),
        family,
        search_name,
        hint,
    })
}

/// The directories this OS keeps installed fonts in.
pub fn system_font_dirs() -> Vec<PathBuf> {
    #[allow(unused_mut)]
    let mut dirs: Vec<PathBuf> = Vec::new();

    #[cfg(target_os = "macos")]
    {
        dirs.push(PathBuf::from("/System/Library/Fonts"));
        dirs.push(PathBuf::from("/System/Library/Fonts/Supplemental"));
        dirs.push(PathBuf::from("/Library/Fonts"));
        dirs.push(crate::home().join("Library").join("Fonts"));
        // Fonts macOS downloads on demand live in per-asset directories under
        // AssetsV2 rather than in `/System/Library/Fonts`.
        if let Ok(entries) = fs::read_dir("/System/Library/AssetsV2") {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with("com_apple_MobileAsset_Font") {
                    dirs.push(entry.path());
                }
            }
        }
    }

    #[cfg(target_os = "linux")]
    {
        dirs.push(PathBuf::from("/usr/share/fonts"));
        dirs.push(PathBuf::from("/usr/local/share/fonts"));
        dirs.push(crate::home().join(".local").join("share").join("fonts"));
        dirs.push(crate::home().join(".fonts"));
    }

    #[cfg(target_os = "windows")]
    {
        if let Ok(windir) = std::env::var("WINDIR") {
            dirs.push(PathBuf::from(windir).join("Fonts"));
        }
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            dirs.push(
                PathBuf::from(local)
                    .join("Microsoft")
                    .join("Windows")
                    .join("Fonts"),
            );
        }
    }

    dirs
}

/// Minimal synthetic fonts for tests: the parser only reads the sfnt table
/// directory and the `name` table, so a test face needs nothing else.
#[cfg(test)]
pub(crate) mod test_support {
    fn name_table(names: &[(u16, &str)]) -> Vec<u8> {
        let mut strings = Vec::new();
        let mut records = Vec::new();
        for (id, value) in names {
            let units: Vec<u16> = value.encode_utf16().collect();
            records.push((*id, units.len() * 2, strings.len()));
            for unit in units {
                strings.extend_from_slice(&unit.to_be_bytes());
            }
        }
        let string_offset = 6 + records.len() * 12;
        let mut table = Vec::new();
        table.extend_from_slice(&0u16.to_be_bytes());
        table.extend_from_slice(&(records.len() as u16).to_be_bytes());
        table.extend_from_slice(&(string_offset as u16).to_be_bytes());
        for (id, length, offset) in &records {
            table.extend_from_slice(&3u16.to_be_bytes());
            table.extend_from_slice(&1u16.to_be_bytes());
            table.extend_from_slice(&0x0409u16.to_be_bytes());
            table.extend_from_slice(&id.to_be_bytes());
            table.extend_from_slice(&(*length as u16).to_be_bytes());
            table.extend_from_slice(&(*offset as u16).to_be_bytes());
        }
        table.extend_from_slice(&strings);
        table
    }

    fn directory(name_offset: u32, name_length: u32) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&0x0001_0000u32.to_be_bytes());
        out.extend_from_slice(&1u16.to_be_bytes()); // numTables
        out.extend_from_slice(&16u16.to_be_bytes()); // searchRange
        out.extend_from_slice(&0u16.to_be_bytes()); // entrySelector
        out.extend_from_slice(&0u16.to_be_bytes()); // rangeShift
        out.extend_from_slice(b"name");
        out.extend_from_slice(&0u32.to_be_bytes());
        out.extend_from_slice(&name_offset.to_be_bytes());
        out.extend_from_slice(&name_length.to_be_bytes());
        out
    }

    /// One synthetic TrueType file with the given `name` records.
    pub fn sfnt(names: &[(u16, &str)]) -> Vec<u8> {
        let table = name_table(names);
        let table_offset = 12 + 16;
        let mut font = directory(table_offset as u32, table.len() as u32);
        font.extend_from_slice(&table);
        font
    }

    /// One synthetic TrueType collection holding the given faces.
    pub fn ttc(faces: &[Vec<(u16, &str)>]) -> Vec<u8> {
        let table_at: Vec<Vec<u8>> = faces.iter().map(|names| name_table(names)).collect();
        let header_len = 12 + faces.len() * 4;
        let face_len = 12 + 16;
        let mut cursor = header_len + faces.len() * face_len;
        let mut records = Vec::new();
        for table in &table_at {
            records.push((cursor as u32, table.len() as u32));
            cursor += table.len();
        }
        let mut out = Vec::new();
        out.extend_from_slice(b"ttcf");
        out.extend_from_slice(&0x0001_0000u32.to_be_bytes());
        out.extend_from_slice(&(faces.len() as u32).to_be_bytes());
        for index in 0..faces.len() {
            out.extend_from_slice(&((header_len + index * face_len) as u32).to_be_bytes());
        }
        for (offset, length) in records {
            out.extend_from_slice(&directory(offset, length));
        }
        for table in table_at {
            out.extend_from_slice(&table);
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(label: &str) -> PathBuf {
        static SEQUENCE: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "zem-fonts-{label}-{}-{}",
            std::process::id(),
            SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).expect("scratch dir");
        dir
    }

    #[test]
    fn style_hints_match_the_clients_labels() {
        let regular = detect_style_hint("JetBrains Mono Regular");
        assert_eq!(
            regular,
            StyleHint {
                bold: false,
                italic: false,
                regular: true,
                weight: 400
            }
        );
        let bold = detect_style_hint("jetbrains mono nl nerd font mono bold");
        assert!(bold.bold && !bold.italic && bold.weight == 700);
        let bold_italic = detect_style_hint("Symbols Nerd Font Bold Italic");
        assert!(bold_italic.bold && bold_italic.italic && bold_italic.weight == 700);
        assert_eq!(detect_style_hint("Inter Extra Light").weight, 200);
        assert_eq!(detect_style_hint("Inter Semi Bold").weight, 600);
        assert_eq!(detect_style_hint("Inter Black").weight, 900);
        assert_eq!(detect_style_hint("Inter Oblique").italic, true);
    }

    #[test]
    fn resolves_the_best_face_and_its_style() {
        let dir = scratch("styles");
        let regular = test_support::sfnt(&[
            (1, "Test Mono"),
            (2, "Regular"),
            (4, "Test Mono Regular"),
            (6, "TestMono-Regular"),
        ]);
        let bold = test_support::sfnt(&[
            (1, "Test Mono"),
            (2, "Bold"),
            (4, "Test Mono Bold"),
            (6, "TestMono-Bold"),
        ]);
        let italic = test_support::sfnt(&[
            (1, "Test Mono"),
            (2, "Italic"),
            (4, "Test Mono Italic"),
            (6, "TestMono-Italic"),
        ]);
        fs::write(dir.join("TestMono-Regular.ttf"), &regular).expect("regular");
        fs::write(dir.join("TestMono-Bold.ttf"), &bold).expect("bold");
        fs::write(dir.join("TestMono-Italic.ttf"), &italic).expect("italic");

        let cache = FontCache::new(vec![dir]);
        assert_eq!(cache.families(), vec!["Test Mono".to_string()]);

        let pick = |matchers: &[&str]| {
            cache
                .resolve(&matchers.iter().map(|m| m.to_string()).collect::<Vec<_>>())
                .map(|font| font.bytes)
        };
        assert_eq!(pick(&["test mono"]), Some(regular.clone()));
        assert_eq!(pick(&["test mono regular"]), Some(regular.clone()));
        assert_eq!(pick(&["test mono bold"]), Some(bold));
        assert_eq!(pick(&["test mono italic"]), Some(italic));
        assert_eq!(pick(&["not installed"]), None);
        assert_eq!(pick(&[]), None);
    }

    #[test]
    fn reads_every_face_of_a_collection() {
        let dir = scratch("collection");
        let collection = test_support::ttc(&[
            vec![
                (1, "Alpha Collection"),
                (2, "Regular"),
                (4, "Alpha Collection Regular"),
                (6, "AlphaCollection-Regular"),
            ],
            vec![
                (1, "Beta Collection"),
                (2, "Regular"),
                (4, "Beta Collection Regular"),
                (6, "BetaCollection-Regular"),
            ],
        ]);
        fs::write(dir.join("Collection.ttc"), &collection).expect("collection");

        let cache = FontCache::new(vec![dir]);
        assert_eq!(
            cache.families(),
            vec![
                "Alpha Collection".to_string(),
                "Beta Collection".to_string()
            ]
        );
        let beta = cache
            .resolve(&["beta collection".to_string()])
            .expect("beta");
        assert_eq!(beta.bytes, collection);
        assert_eq!(beta.content_type, "font/collection");
    }

    #[test]
    fn scans_nested_font_directories() {
        let dir = scratch("nested");
        let nested = dir.join("Supplemental").join("Extra");
        fs::create_dir_all(&nested).expect("nested dir");
        let font = test_support::sfnt(&[(1, "Deep Font"), (4, "Deep Font Regular")]);
        fs::write(nested.join("Deep.ttf"), &font).expect("deep font");
        fs::write(dir.join("not-a-font.txt"), "hello").expect("ignored");

        let cache = FontCache::new(vec![dir.join("missing"), dir]);
        assert_eq!(cache.families(), vec!["Deep Font".to_string()]);
        assert_eq!(
            cache
                .resolve(&["deep font".to_string()])
                .map(|font| font.bytes),
            Some(font)
        );
    }
}
