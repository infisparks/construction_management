-- 1. Safely normalize any full Supabase Storage URLs in project_files.file_url
--    to relative storage paths (so changing your app or Supabase domain never breaks links).
--    Does NOT delete any rows or harm existing data.
UPDATE public.project_files
SET file_url = regexp_replace(
  file_url,
  '^https?://[^/]+/storage/v1/object/public/project-documents/',
  ''
)
WHERE file_url ~ '^https?://[^/]+/storage/v1/object/public/project-documents/';

-- 2. Inspect any old rows that only have expired browser blob: URLs (these need re-upload)
SELECT id, document_no, title, file_name, created_at, file_url
FROM public.project_files
WHERE is_deleted = false
  AND file_url LIKE 'blob:%'
ORDER BY created_at DESC;
