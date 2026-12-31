ALTER TABLE "reservations" ADD COLUMN "condition_resolution_status" text DEFAULT 'open' NOT NULL;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "condition_admin_notes" text;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "condition_resolved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "condition_resolved_by" text;--> statement-breakpoint
CREATE INDEX "reservations_condition_queue_idx" ON "reservations" USING btree ("condition_status","condition_resolution_status");--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_condition_resolution_status_check" CHECK ("reservations"."condition_resolution_status" IN ('open', 'acknowledged', 'resolved', 'dismissed'));