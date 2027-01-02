-- The sample menus gave every dish the same stock photo: sliced beef, also on vegetarian dishes.
-- Without a photo the page shows its plain dish icon. Photos that a restaurant uploaded are not touched.
UPDATE "MenuItem" SET "imageUrl" = NULL WHERE "imageUrl" LIKE 'https://images.unsplash.com/photo-1504674900247-0877df9cc836%';
UPDATE "Combo" SET "imageUrl" = NULL WHERE "imageUrl" LIKE 'https://images.unsplash.com/photo-1504674900247-0877df9cc836%';
