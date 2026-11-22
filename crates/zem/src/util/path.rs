use std::path::{Path, PathBuf};

use anyhow::{Context, Result};

/// Check if a path is within a base directory.
/// Returns true if `path` is the same as `base` or is a descendant of `base`.
pub fn is_within_directory(path: &Path, base: &Path) -> bool {
    match path.strip_prefix(base) {
        Ok(_) => true,
        Err(_) => path == base,
    }
}

/// Canonicalize a path, resolving symlinks and normalizing.
/// For non-existent paths, tries to canonicalize the closest existing ancestor.
pub fn canonicalize_path(path: &str) -> Result<PathBuf> {
    let p = Path::new(path);

    // Try direct canonicalization first
    if let Ok(canonical) = p.canonicalize() {
        return Ok(canonical);
    }

    // If path doesn't exist, try canonicalizing parent
    if let Some(parent) = p.parent() {
        if let Ok(canonical_parent) = parent.canonicalize() {
            // Append the file/dir name to the canonical parent
            if let Some(name) = p.file_name() {
                return Ok(canonical_parent.join(name));
            }
            return Ok(canonical_parent);
        }
    }

    anyhow::bail!("cannot resolve path: {}", path)
}

/// Validate that a session's cwd is within the workspace's base directory.
/// Returns Ok(()) if valid, or Err with a descriptive message.
pub fn validate_session_cwd(cwd: &str, workspace_base: Option<&str>) -> Result<()> {
    // If no workspace base directory is set, allow any path
    let workspace_base = match workspace_base {
        Some(base) => base,
        None => return Ok(()),
    };

    let cwd_canonical = canonicalize_path(cwd).context("failed to resolve session cwd path")?;
    let base_canonical =
        canonicalize_path(workspace_base).context("failed to resolve workspace base directory")?;

    if !is_within_directory(&cwd_canonical, &base_canonical) {
        anyhow::bail!(
            "session cwd '{}' is outside workspace base directory '{}'",
            cwd,
            workspace_base
        );
    }

    Ok(())
}

/// Validate that a session's base directory is within the workspace's base directory.
/// Returns Ok(()) if valid, or Err with a descriptive message.
pub fn validate_session_base(session_base: &str, workspace_base: Option<&str>) -> Result<()> {
    // If no workspace base directory is set, allow any path
    let workspace_base = match workspace_base {
        Some(base) => base,
        None => return Ok(()),
    };

    let session_base_canonical =
        canonicalize_path(session_base).context("failed to resolve session base directory")?;
    let workspace_base_canonical =
        canonicalize_path(workspace_base).context("failed to resolve workspace base directory")?;

    if !is_within_directory(&session_base_canonical, &workspace_base_canonical) {
        anyhow::bail!(
            "session base directory '{}' is outside workspace base directory '{}'",
            session_base,
            workspace_base
        );
    }

    Ok(())
}

/// Validate that a task/pane cwd is within the session's base directory.
/// Returns Ok(()) if valid, or Err with a descriptive message.
pub fn validate_task_cwd(cwd: &str, session_base: Option<&str>) -> Result<()> {
    // If no session base directory is set, allow any path
    let session_base = match session_base {
        Some(base) => base,
        None => return Ok(()),
    };

    let cwd_canonical = canonicalize_path(cwd).context("failed to resolve task cwd path")?;
    let base_canonical =
        canonicalize_path(session_base).context("failed to resolve session base directory")?;

    if !is_within_directory(&cwd_canonical, &base_canonical) {
        anyhow::bail!(
            "task cwd '{}' is outside session base directory '{}'",
            cwd,
            session_base
        );
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn test_is_within_directory() {
        let base = Path::new("/tmp/sessions");
        let inside = Path::new("/tmp/sessions/my-app");
        let outside = Path::new("/etc/passwd");

        assert!(is_within_directory(inside, base));
        assert!(!is_within_directory(outside, base));
        assert!(is_within_directory(base, base));
    }

    #[test]
    fn test_validate_session_cwd_no_base() {
        // Should pass when no workspace base is set
        assert!(validate_session_cwd("/any/path", None).is_ok());
    }

    #[test]
    fn test_validate_session_cwd_with_base() {
        // Create temp directories for testing
        let tmp = std::env::temp_dir().join("zem_test_validate_session_cwd");
        let workspace_base = tmp.join("workspace");
        let session_cwd = tmp.join("workspace").join("session");

        fs::create_dir_all(&workspace_base).unwrap();
        fs::create_dir_all(&session_cwd).unwrap();

        let workspace_base_str = workspace_base.to_str().unwrap();
        let session_cwd_str = session_cwd.to_str().unwrap();

        // Should pass when session is inside workspace
        assert!(validate_session_cwd(session_cwd_str, Some(workspace_base_str)).is_ok());

        // Should fail when session is outside workspace
        let outside_cwd = tmp.join("outside").join("session");
        fs::create_dir_all(&outside_cwd).unwrap();
        let outside_cwd_str = outside_cwd.to_str().unwrap();
        assert!(validate_session_cwd(outside_cwd_str, Some(workspace_base_str)).is_err());

        // Cleanup
        fs::remove_dir_all(&tmp).ok();
    }
}
