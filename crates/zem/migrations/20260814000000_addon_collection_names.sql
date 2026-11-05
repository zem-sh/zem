-- Repair addon-managed collection display names created before manifest names
-- were propagated to the collections registry.
UPDATE collections
SET name = CASE
    WHEN id = 'sh.zem.base:Explorer' THEN 'Explorer'
    WHEN id = 'sh.zem.base:Notes' THEN 'Notes'
    WHEN id = 'sh.zem.base:agent' THEN 'Agents'
    WHEN (name IS NULL OR trim(name) = '') THEN COALESCE(source_id, id)
    ELSE name
END,
updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE managed_by = 'addon'
  AND (
    name IS NULL
    OR trim(name) = ''
    OR id IN (
      'sh.zem.base:Explorer',
      'sh.zem.base:Notes',
      'sh.zem.base:agent'
    )
  );
