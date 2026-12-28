ALTER TABLE "store_items" ADD COLUMN "theme" text;--> statement-breakpoint
ALTER TABLE "store_items" ADD COLUMN "prestigePrice" integer;--> statement-breakpoint
ALTER TABLE "store_items" ADD CONSTRAINT "store_items_theme_unique" UNIQUE("theme");--> statement-breakpoint
DELETE FROM "store_items" WHERE "type" = 'profile' AND "title" = 'Default Profile';--> statement-breakpoint
INSERT INTO "store_items" ("title", "description", "type", "price", "prestigePrice", "theme", "itemURL", "isAvailable", "announcedAt") VALUES
	('Edgy', 'Seu perfil em vídeo, desenhado à mão.', 'profile', 0, 5, 'flip3d_profile', 'https://girae.io/designs/flip3d_profile.jpg', false, now()),
	('Letreiro', 'Seu nome gigante por cima do seu card favorito.', 'profile', 0, 3, 'letreiro_profile', 'https://girae.io/designs/letreiro_profile.jpg', false, now()),
	('Frase', 'Seu perfil inteiro em uma frase.', 'profile', 0, 3, 'frase_profile', 'https://girae.io/designs/frase_profile.jpg', false, now()),
	('Ficha', 'Tudo em ordem, em uma ficha limpa.', 'profile', 20000, NULL, 'ficha_profile', 'https://girae.io/designs/ficha_profile.jpg', true, now()),
	('Índice', 'Uma página inteira na sua cor favorita.', 'profile', 30000, NULL, 'indice_profile', 'https://girae.io/designs/indice_profile.jpg', true, now()),
	('Galeria', 'Suas imagens penduradas em volta do seu nome.', 'profile', 40000, NULL, 'galeria_profile', 'https://girae.io/designs/galeria_profile.jpg', true, now());--> statement-breakpoint
INSERT INTO "bought_items" ("userId", "itemId") SELECT p."userId", s."id" FROM "user_profiles" p, "store_items" s WHERE p."ownsEdgy" AND s."theme" = 'flip3d_profile';--> statement-breakpoint
UPDATE "user_profiles" p SET "equipedProfileId" = s."id" FROM "store_items" s WHERE p."profileTheme" = 'flip3d_profile' AND s."theme" = 'flip3d_profile';
