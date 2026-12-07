-- POST SALES CALLS: THE ORGANISATION'S OWN NUMBERS (7 Dec 2026, from sir's "Mobile no.pdf").
-- Calls to and from Jain Group's own phones - staff, WhatsApp marketing SIMs, OTP SIMs, spare and
-- surrendered SIMs, the security desk - are conversations inside the organisation, not customer calls.
-- This is the list of those numbers. Everything is matched on the LAST TEN DIGITS, because FasterQ
-- sends +919831... and a person types 9831... .
-- The Call Recordings tab and the call-ticket automation both leave these calls out (is_internal).
create table if not exists postsales.internal_numbers (
  last10 text primary key check (last10 ~ '^[0-9]{10}$'),
  label text not null,                       -- as the directory writes it, e.g. "Manash - whats app marketing"
  kind text not null default 'staff' check (kind in ('staff','marketing','otp','unused','other')),
  status text,                               -- the directory's Status column: Surrendar, Switch off, whats app marketing...
  email text,
  source text not null default 'directory 7 Dec 2026',
  added_by text,
  added_at timestamptz not null default now());

alter table postsales.internal_numbers enable row level security;
drop policy if exists internal_numbers_read on postsales.internal_numbers;
create policy internal_numbers_read on postsales.internal_numbers for select to authenticated using (postsales.can_see_calls());
grant select on postsales.internal_numbers to authenticated;
grant select, insert, update, delete on postsales.internal_numbers to service_role;

insert into postsales.internal_numbers (last10, label, kind, status, email) values
('8910856196','Abhay Mati - Surrendar','unused','Surrendar','system1@thejaingroup.com'),
('9903085111','Akash Nill','staff',null,'socialmedia@thejaingroup.com'),
('8617258732','Amit Kr. Routh','staff',null,null),
('8617258722','Anirban Majumder','staff',null,null),
('8910863852','Ankita Bhand - Surrendar','unused','Surrendar',null),
('9903788200','Ankita Bhandari','staff',null,null),
('9230971531','Arijit Das Chowdhury','staff',null,null),
('9831363616','Arijit Sarkar','staff',null,null),
('7044222888','Arupam - whats app marketing','marketing','whats app marketing',null),
('9163443323','Ashok Bose','staff',null,null),
('9903821111','Avishek Das','staff',null,null),
('9748902111','Avishek Shaw','staff',null,null),
('9831282170','Ayush Ruia','staff',null,null),
('8617258735','Sayan Saha','staff',null,null),
('9831359900','Biswanath Jana','staff',null,null),
('9330026769','Dhrubajyoti Adhikari','staff',null,null),
('8910363834','Dibas Pal','staff',null,null),
('9903910230','Dipanwita Chatterjee','staff',null,null),
('9748120444','Gokhul Saha','staff',null,null),
('9007926600','Gyan Prakash Pandey','staff',null,null),
('9230967051','Gyanprakash OTP','otp',null,null),
('8617258723','Gyanprakash OTP','otp',null,null),
('9903022922','IT Stock','unused',null,null),
('8617258702','Janmuhammd','staff',null,null),
('9903994800','Jit Sen','staff',null,null),
('7044111333','Jiya Das','staff',null,null),
('9330026761','Joy Biswas','staff',null,null),
('9230992828','Khusbu Singh','staff',null,null),
('9831159799','Lina Mohata','staff',null,null),
('9831503444','Madhumita Das','staff',null,null),
('9830271123','Manash - whats app marketing','marketing','whats app marketing',null),
('8617258726','Manash Das','staff',null,null),
('8420004343','Megha Mitra','staff',null,null),
('9330026556','Miraj Ahmed','staff',null,null),
('9903958800','Mithun Ghosh','staff',null,null),
('9831045811','Mitra Brun','staff',null,null),
('9903036669','Nabanita Das','staff',null,null),
('8420541541','Pallabita Ghosh','staff',null,null),
('8617258707','Parash Routh - Whats app marketing','marketing','Whats app marketing',null),
('9330026768','Piyasa Guha','staff',null,null),
('9831375900','Rani Das','staff',null,null),
('9230992788','Rima Das Mondal','staff',null,null),
('9831900222','Rima Gurukul','staff',null,null),
('9830471123','Rishvi no. - whats app marketing','marketing','whats app marketing',null),
('8617258715','Riya Graphics','other',null,null),
('9007576657','Riya Roy','staff',null,null),
('9831798855','Sadiqu Ahmad','staff',null,null),
('8617258704','Samra Saha','staff',null,null),
('9230971529','Sanchali Das Gupta','staff',null,null),
('9230992799','Sanchari Mitra','staff',null,null),
('9163983355','Sandip Das','staff',null,null),
('9230971530','Sanhita','staff',null,null),
('9903009070','Santosh Kumar','staff',null,null),
('9831182225','Shafat Mehar','staff',null,null),
('9903641111','Shantanu Goswami','staff',null,null),
('9831047811','Shantanu Naskar','staff',null,null),
('9230967052','Sourish Podder','staff',null,null),
('9330026066','Souvik Paul','staff',null,null),
('8617258718','Srestha Sarkar','staff',null,null),
('9903066646','Sreyoshee Mukherjee','staff',null,null),
('8617258705','Sriyans Ruia - Switch off','unused','Switch off',null),
('9831203912','Subham Gupta Hotel','other',null,null),
('9903322202','Subrata Das','staff',null,null),
('9330026077','Suchandra Das','staff',null,null),
('9230971532','Sudhir Goenka','staff',null,null),
('9007320320','Sukanya Saha','staff',null,null),
('9831913555','Sumit Singh','staff',null,null),
('9330026767','Surajit Paul - Whats app marketing','marketing','Whats app marketing',null),
('9903959733','Susmita Sarkar','staff',null,null),
('9903088846','Suvrajyoti Dey','staff',null,null),
('9831313512','Swapan Das','staff',null,null),
('9330293180','Switch off - Surrendar','unused','Surrendar',null),
('9163992266','Tanmay Das','staff',null,null),
('8617258708','Tanushree Chattergee','staff',null,null),
('9903815555','Tapan Samanta','staff',null,null),
('9330026763','Uzma Ahmed','staff',null,null),
('9830971123','Joy Biswas Security','other',null,null),
('9830030974','Dhruti Patel','staff',null,null),
('9830135333','Uma Chatterjee','staff',null,null),
('9830030732','Debabrata Paul','staff',null,null)
on conflict (last10) do nothing;
