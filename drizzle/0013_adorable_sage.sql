ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "door_access_type" text;
--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "door_access_message" text;
--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "door_temp_code" text;
--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "reservations" ADD CONSTRAINT "reservations_door_access_type_check" CHECK ("reservations"."door_access_type" IN ('fingerprint', 'passcode', 'temp_code')); EXCEPTION WHEN duplicate_object THEN NULL; END $$;