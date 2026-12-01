-- Recover expired blob: URLs in public.project_files by matching actual files in Supabase storage.objects
-- Safe: ONLY updates rows where file_url currently starts with 'blob:' AND a matching file exists in storage.objects.

WITH matched_storage AS (
  SELECT DISTINCT ON (pf.id)
    pf.id AS project_file_id,
    obj.name AS storage_path
  FROM public.project_files pf
  JOIN storage.objects obj
    ON obj.bucket_id = 'project-documents'
   AND (
     obj.name LIKE '%_' || regexp_replace(pf.file_name, '[^a-zA-Z0-9.-]', '_', 'g')
     OR obj.name LIKE '%/' || regexp_replace(pf.file_name, '[^a-zA-Z0-9.-]', '_', 'g')
     OR lower(obj.name) LIKE '%' || lower(pf.file_name)
   )
  WHERE pf.file_url LIKE 'blob:%'
  ORDER BY pf.id, obj.created_at DESC
)
UPDATE public.project_files pf
SET file_url = ms.storage_path
FROM matched_storage ms
WHERE pf.id = ms.project_file_id;

-- Check if any active rows still have blob: URLs (meaning no matching file exists in storage.objects)
SELECT id, document_no, title, file_name, created_at, file_url
FROM public.project_files
WHERE is_deleted = false
  AND file_url LIKE 'blob:%'
ORDER BY created_at DESC;
