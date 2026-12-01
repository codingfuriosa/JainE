-- SYSTEM FEEDBACKS: LATER COMMENTS ON A GIVEN FEEDBACK (28 Nov 2026, Ayush: "the users we are providing the Feedback to,
-- give a feedback ... later comments regarding it can be given by the same user as well").
-- A rater's rating + remarks stay locked once submitted; under it the SAME rater can add dated follow-up comments
-- (Give Feedback > Archive > open one). Systems people read them on the feedback's page beside the rating.
-- Applied by one-time cron sf_comments_once 20:15 IST 28 Nov (no DDL in office hours).

create table if not exists feedback.system_response_comments (
  id           bigserial primary key,
  response_id  bigint not null references feedback.system_responses(id) on delete cascade,
  author_email text   not null default lower(app.current_user_email()),
  body         text   not null check (length(btrim(body)) between 1 and 2000),
  created_at   timestamptz not null default now()
);
create index if not exists system_response_comments_resp on feedback.system_response_comments (response_id, created_at);
alter table feedback.system_response_comments enable row level security;
revoke all on feedback.system_response_comments from public, anon;
grant select, insert on feedback.system_response_comments to authenticated;
grant usage, select on sequence feedback.system_response_comments_id_seq to authenticated;
grant all on feedback.system_response_comments to service_role;

-- read: Systems, or the rater of that feedback
create policy system_response_comments_read on feedback.system_response_comments for select to authenticated
  using (feedback.is_systems() or exists (select 1 from feedback.system_responses r
          where r.id = response_id and r.rater_email = lower(app.current_user_email())));
-- write: only the person who gave that feedback, as themself
create policy system_response_comments_insert on feedback.system_response_comments for insert to authenticated
  with check (author_email = lower(app.current_user_email())
          and exists (select 1 from feedback.system_responses r
          where r.id = response_id and r.rater_email = lower(app.current_user_email())));
-- every new comment goes to the people who executed that feature/fix (Ayush, 28 Nov 2026): a bell notification
-- (acc.notifications kind 'sf_comment', project_id = the System Feedback item id; the bell opens feedback_hub/sys/<id>)
create or replace function feedback.sf_comment_notify() returns trigger
language plpgsql security definer set search_path to '' as $$
declare it record; who text;
begin
  select i.id, i.title, i.executed_by into it
    from feedback.system_responses r join feedback.system_items i on i.id = r.item_id where r.id = new.response_id;
  if it.id is null then return new; end if;
  select coalesce(nullif(btrim(p.full_name),''), new.author_email) into who from acc.user_profile p where lower(p.email) = new.author_email limit 1;
  insert into acc.notifications (recipient, kind, project_id, title, body)
  select distinct lower(e), 'sf_comment', it.id,
         left(coalesce(who, new.author_email) || ' commented on "' || it.title || '": ' || new.body, 200), new.body
    from unnest(coalesce(it.executed_by, '{}'::text[])) e
   where lower(e) <> new.author_email;
  return new;
end $$;
revoke all on function feedback.sf_comment_notify() from public, anon, authenticated;
create trigger system_response_comments_notify after insert on feedback.system_response_comments
  for each row execute function feedback.sf_comment_notify();
notify pgrst, 'reload schema';
