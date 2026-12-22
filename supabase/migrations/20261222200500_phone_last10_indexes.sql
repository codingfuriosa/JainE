-- Phone-number indexes for postsales.buyer_candidates (who does this number belong to?).
-- It compares postsales.last10(<phone>) on three tables, and with no index on that expression it read every row of
-- each - 25,000 Farvision contacts among them - several times per call. That made saving calls slow enough to be
-- cancelled at PostgREST's 8 seconds (19 and 21-22 Dec 2026). The expressions and the "deleted_at is null" parts
-- match the function's own conditions, which is what lets the planner use them. Nothing else changes.
set local lock_timeout = '5s';

create index if not exists farvision_contacts_phone_last10
  on cust.farvision_contacts (postsales.last10(contact_phone)) where deleted_at is null;

create index if not exists customers_phone_last10
  on cust.customers (postsales.last10(phone)) where deleted_at is null;

create index if not exists booking_applicants_mobile_last10
  on postsales.booking_applicants (postsales.last10(mobile));

analyze cust.farvision_contacts;
analyze cust.customers;
analyze postsales.booking_applicants;
