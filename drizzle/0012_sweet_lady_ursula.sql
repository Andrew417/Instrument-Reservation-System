CREATE TABLE IF NOT EXISTS "door_passcodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slot_number" integer NOT NULL,
	"code" text NOT NULL,
	"label" text,
	"confirmed_on_lock" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint
		WHERE conname = 'door_passcodes_slot_number_key'
			AND conrelid = 'public.door_passcodes'::regclass
	) THEN
		ALTER TABLE "door_passcodes" ADD CONSTRAINT "door_passcodes_slot_number_key" UNIQUE("slot_number");
	END IF;
EXCEPTION
	WHEN duplicate_object OR duplicate_table THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint
		WHERE conname = 'door_passcodes_code_key'
			AND conrelid = 'public.door_passcodes'::regclass
	) THEN
		ALTER TABLE "door_passcodes" ADD CONSTRAINT "door_passcodes_code_key" UNIQUE("code");
	END IF;
EXCEPTION
	WHEN duplicate_object OR duplicate_table THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint
		WHERE conname = 'door_passcodes_slot_number_check'
			AND conrelid = 'public.door_passcodes'::regclass
	) THEN
		ALTER TABLE "door_passcodes" ADD CONSTRAINT "door_passcodes_slot_number_check" CHECK ("door_passcodes"."slot_number" >= 1 AND "door_passcodes"."slot_number" <= 10);
	END IF;
EXCEPTION
	WHEN duplicate_object OR duplicate_table THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pg_constraint
		WHERE conname = 'door_passcodes_code_check'
			AND conrelid = 'public.door_passcodes'::regclass
	) THEN
		ALTER TABLE "door_passcodes" ADD CONSTRAINT "door_passcodes_code_check" CHECK ("door_passcodes"."code" ~ '^[0-9]{6,12}$');
	END IF;
EXCEPTION
	WHEN duplicate_object OR duplicate_table THEN NULL;
END $$;
