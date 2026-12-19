ALTER TYPE "public"."ticket_status" ADD VALUE IF NOT EXISTS 'open';--> statement-breakpoint
ALTER TYPE "public"."ticket_status" ADD VALUE IF NOT EXISTS 'claimed';--> statement-breakpoint
ALTER TYPE "public"."ticket_status" ADD VALUE IF NOT EXISTS 'ready_for_retest';--> statement-breakpoint
ALTER TYPE "public"."ticket_status" ADD VALUE IF NOT EXISTS 'retest_pass';--> statement-breakpoint
ALTER TYPE "public"."ticket_status" ADD VALUE IF NOT EXISTS 'closed';--> statement-breakpoint
ALTER TYPE "public"."ticket_status" ADD VALUE IF NOT EXISTS 'reopened';--> statement-breakpoint
ALTER TYPE "public"."ticket_status" ADD VALUE IF NOT EXISTS 'parked';--> statement-breakpoint
ALTER TYPE "public"."ticket_status" ADD VALUE IF NOT EXISTS 'blocked';--> statement-breakpoint
ALTER TYPE "public"."ticket_status" ADD VALUE IF NOT EXISTS 'closed_not_a_defect';--> statement-breakpoint
DO $$ BEGIN CREATE TYPE "public"."severity" AS ENUM('critical','high','medium','low'); EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
ALTER TABLE "tickets" ALTER COLUMN "status" SET DEFAULT 'open';--> statement-breakpoint
UPDATE "tickets" SET "status"='open' WHERE "status"='todo';--> statement-breakpoint
UPDATE "tickets" SET "status"='ready_for_retest' WHERE "status"='in_review';--> statement-breakpoint
UPDATE "tickets" SET "status"='closed' WHERE "status"='done';--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "external_id" varchar(100);--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "severity" "severity";--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "workstream" varchar(255);--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "tier" varchar(100);--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "area" varchar(255);--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "validator_verdict" varchar(100);--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "validator_rationale" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "evidence_level" varchar(100);--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "affected_count" integer;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "affected_sample_ids" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "root_cause" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "permanent_fix" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "prevention" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "retest_criteria" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "retest_result" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "owner_id" integer REFERENCES "users"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "owner_name" varchar(255);--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "parent_root_id" integer REFERENCES "tickets"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "parent_root_external_id" varchar(100);--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN IF NOT EXISTS "source" varchar(255);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tickets_project_external_idx" ON "tickets" ("project_id","external_id") WHERE "external_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tickets_project_status_idx" ON "tickets" ("project_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tickets_project_workstream_idx" ON "tickets" ("project_id","workstream");
