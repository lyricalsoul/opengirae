CREATE INDEX "card_draw_history_user_idx" ON "card_draw_history" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "linked_accounts_user_idx" ON "linked_accounts" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "users_username_lower_idx" ON "users" USING btree (lower("username"));