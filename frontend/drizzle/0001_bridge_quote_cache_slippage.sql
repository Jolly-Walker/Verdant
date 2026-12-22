DROP INDEX "idx_bridge_quotes_cache_lookup";--> statement-breakpoint
ALTER TABLE "bridge_quotes_cache" ADD COLUMN "slippage_percent" text DEFAULT '0.5' NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_bridge_quotes_cache_lookup" ON "bridge_quotes_cache" USING btree ("from_chain","to_chain","token","amount_wei","recipient","slippage_percent");