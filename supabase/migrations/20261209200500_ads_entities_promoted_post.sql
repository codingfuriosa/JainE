-- JainE Desk > Social Media Report "Boost spend" (9 Dec 2026, Ayush: "the Amount in Total paid for Boost is required").
-- Each Meta ad now keeps the post it promotes, so a boost's spend can be tied to the Instagram / Facebook post:
--   post_id     = creative.effective_object_story_id  (Facebook Page post, '<page>_<post>')
--   ig_media_id = creative.effective_instagram_media_id (Instagram media id, = camp.social_posts.id for Instagram)
-- ads-daily-sync fills them on its next entity read (it checks the columns exist first).
alter table camp.ads_entities add column if not exists post_id text;
alter table camp.ads_entities add column if not exists ig_media_id text;
create index if not exists ads_entities_post_idx on camp.ads_entities (post_id) where post_id is not null;
create index if not exists ads_entities_ig_media_idx on camp.ads_entities (ig_media_id) where ig_media_id is not null;
notify pgrst, 'reload schema';
