-- WhatsApp images for an email design: the team downloads them from Admin -> Emails -> Designs and shares them.
-- whatsapp_images: [{ "url": "<public image url>", "label": "Portrait 1080x1350" }, ...]
alter table public.email_designs
  add column if not exists whatsapp_images jsonb not null default '[]'::jsonb,
  add column if not exists whatsapp_caption text;
