CREATE TABLE IF NOT EXISTS "door_passcodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slot_number" integer NOT NULL,
	"code" text NOT NULL,
	"label" text,
	"confirmed_on_lock" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "door_passcodes_slot_number_key" UNIQUE("slot_number"),
	CONSTRAINT "door_passcodes_code_key" UNIQUE("code"),
	CONSTRAINT "door_passcodes_slot_number_check" CHECK ("door_passcodes"."slot_number" BETWEEN 1 AND 10),
	CONSTRAINT "door_passcodes_code_check" CHECK ("door_passcodes"."code" ~ '^[0-9]{6}$')
);
--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN IF NOT EXISTS "door_passcode_id" uuid;
--> statement-breakpoint
DO $$ BEGIN ALTER TABLE "reservations" ADD CONSTRAINT "reservations_door_passcode_id_door_passcodes_id_fk" FOREIGN KEY ("door_passcode_id") REFERENCES "public"."door_passcodes"("id") ON DELETE set null ON UPDATE no action; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "reservations_door_passcode_id_idx" ON "reservations" USING btree ("door_passcode_id");