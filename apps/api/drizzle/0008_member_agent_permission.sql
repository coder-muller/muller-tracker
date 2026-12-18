-- Agent keys became a permission (agent.create), on for everyone today.
-- Members with no member_access row read as "Básico", which now holds it, so
-- only stored rows need it added. Additive: nothing is removed.
UPDATE "member_access"
SET "permissions" = jsonb_set("permissions", '{agent}', '["create"]'::jsonb, true),
    "updated_at" = now()
WHERE NOT ("permissions" ? 'agent');
