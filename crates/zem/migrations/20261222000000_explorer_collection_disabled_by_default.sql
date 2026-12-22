-- The Explorer collection now declares `default_enabled = false` in the base
-- addon manifest. Earlier builds registered every addon collection enabled,
-- so turn off the existing Explorer row once; later user toggles still win.
UPDATE collections
SET enabled = 0,
    updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE id = 'sh.zem.base:Explorer'
  AND managed_by = 'addon';
