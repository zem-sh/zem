-- Repair addon-managed collection display names created before manifest names
-- were propagated to the collections registry.
UPDATE collections
SET name = CASE
    WHEN id = 'com.zem.explorer:Explorer' THEN 'Explorer'
    WHEN id = 'com.zem.notes:Notes' THEN 'Notes'
    WHEN id = 'com.zem.terminal:agent' THEN 'Agents'
    WHEN (name IS NULL OR trim(name) = '') THEN COALESCE(source_id, id)
    ELSE name
END,
updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE managed_by = 'addon'
  AND (
    name IS NULL
    OR trim(name) = ''
    OR id IN (
      'com.zem.explorer:Explorer',
      'com.zem.notes:Notes',
      'com.zem.terminal:agent'
    )
  );
