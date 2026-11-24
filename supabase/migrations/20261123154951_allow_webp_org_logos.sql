UPDATE storage.buckets
SET allowed_mime_types = ARRAY[
	'image/png',
	'image/jpeg',
	'image/webp',
	'image/svg+xml'
]::text[]
WHERE id = 'logos';
