ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "door_passcode_id" uuid;
--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "door_access_type" text;
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint
		WHERE conname = 'reservations_door_passcode_id_door_passcodes_id_fk'
			AND conrelid = 'public.reservations'::regclass
	) THEN
		ALTER TABLE "reservations" ADD CONSTRAINT "reservations_door_passcode_id_door_passcodes_id_fk" FOREIGN KEY ("door_passcode_id") REFERENCES "public"."door_passcodes"("id") ON DELETE set null ON UPDATE no action;
	END IF;
EXCEPTION
	WHEN duplicate_object OR duplicate_table THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint
		WHERE conname = 'reservations_door_access_type_check'
			AND conrelid = 'public.reservations'::regclass
	) THEN
		ALTER TABLE "reservations" ADD CONSTRAINT "reservations_door_access_type_check" CHECK ("reservations"."door_access_type" IN ('fingerprint', 'passcode', 'temp_code', 'opener'));
	END IF;
EXCEPTION
	WHEN duplicate_object OR duplicate_table THEN NULL;
END $$;