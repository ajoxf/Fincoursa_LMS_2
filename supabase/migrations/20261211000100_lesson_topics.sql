-- Live sessions: the topics each session covers, listed under the session on the public course page.
alter table public.lessons add column if not exists topics text[] not null default '{}';
comment on column public.lessons.topics is 'Topics covered in this (live) session, shown publicly on the course page. Edited in Admin -> Courses -> lesson.';
