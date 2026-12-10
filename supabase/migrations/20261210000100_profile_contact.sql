-- Contact details asked for at masterclass registration: WhatsApp (required there, used to add the student
-- to the course's WhatsApp Community) and LinkedIn (optional). Students can change both in Settings.
alter table public.profiles
  add column if not exists whatsapp_number text check (whatsapp_number is null or whatsapp_number ~ '^\+[1-9][0-9]{6,14}$'),
  add column if not exists linkedin_url text check (linkedin_url is null or char_length(linkedin_url) <= 300);
comment on column public.profiles.whatsapp_number is 'International format, e.g. +971501234567. Asked for at masterclass registration.';
comment on column public.profiles.linkedin_url is 'Optional LinkedIn profile URL (https://www.linkedin.com/in/...).';
