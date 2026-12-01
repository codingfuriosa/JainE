-- Reckoner, 23 Nov 2026 (Ayush): parking, Why buy, Ananta specs and nearby, HIRA numbers. Sources: official sites / WB RERA-HIRA registers.
begin;
-- Exotica: car parking is included in the price (3 BHK)
insert into rk.charges (project_id,name,kind,amount,unit,note,parking_included,sort,source,vstatus,entered_by,updated_by,verified_by,verified_at)
select id,'Car parking','parking',null,'lump_sum','Included in the price',true,20,'Workbook Dream Exotica!B7 (3 BHK incl. car parking)','verified','ayushruia1@gmail.com','ayushruia1@gmail.com','ayushruia1@gmail.com',now()
from rk.projects where name='Dream Exotica' and not exists (select 1 from rk.charges c where c.project_id=rk.projects.id and c.kind='parking' and not c.archived);

-- Valley: one covered parking tile, 6L / 6.5L
update rk.charges set name='Covered parking', note='₹6 L / ₹6.5 L', updated_at=now() where id='b8c5e293-8415-42e5-8fa1-3072b248946f';
update rk.charges set archived=true, updated_at=now() where id='8b74981d-413e-47a4-8c45-da68b00ce8f6';

-- Why buy
insert into rk.sales_notes (project_id,kind,body,sort,source,vstatus,entered_by,updated_by,verified_by,verified_at)
select p.id,'usp',v.body,v.s,v.src,'verified','ayushruia1@gmail.com','ayushruia1@gmail.com','ayushruia1@gmail.com',now()
from rk.projects p join (values
 ('Dream Exotica','Singaporean style of living',1,'thejaingroup.com/Dream-Exotica.php'),
 ('Dream Exotica','Traditional and modern features in a serene setting',2,'thejaingroup.com/Dream-Exotica.php'),
 ('Dream Exotica','Ready to move in - low-rise G+4 blocks on 2 acres',3,'thejaingroup.com/Dream-Exotica.php'),
 ('Dream Gurukul','Kids-centric homes: art, music, dance and sport for children',1,'thejaingroup.com/dream_gurukul.php'),
 ('Dream Gurukul','Mentors: Pt. Ajoy Chakraborty (music), Mamata Shankar (dance), Subhaprashanna (art), Bhaichung Bhutia (football)',2,'Workbook Dream Ananta!A14:C18'),
 ('Dream Gurukul','Club Ujjivan, with amenities for children, adults and senior citizens',3,'thejaingroup.com/dream_gurukul.php'),
 ('Dream Gurukul','10 min to the airport; 3 min to the upcoming New Barrackpore Metro',4,'thejaingroup.com/dream_gurukul.php')
) v(proj,body,s,src) on v.proj=p.name;

-- Ananta: premium specs (dreamananta.com "Premium Specs")
insert into rk.sales_notes (project_id,kind,title,body,sort,source,vstatus,entered_by,updated_by,verified_by,verified_at)
select p.id,'other','Premium spec',v.body,v.s,'dreamananta.com - Premium Specs','verified','ayushruia1@gmail.com','ayushruia1@gmail.com','ayushruia1@gmail.com',now()
from rk.projects p join (values
 ('Smart home automation - app, voice and preset scenes',1),
 ('1800 x 1200 mm large-format floor tiles',2),
 ('Smart digital locks with fingerprint',3),
 ('Taller, extra-wide main entrance doors',4),
 ('Body-jet shower panel in the master bath',5)
) v(body,s) on p.name='Dream Ananta';

-- Ananta: nearby from dreamananta.com (km by road where measured from the same pin as Gurukul)
update rk.landmarks set travel_min=2, updated_at=now() where project_id=(select id from rk.projects where name='Dream Ananta') and name='Julien Day School';
insert into rk.landmarks (project_id,name,category,travel_min,distance_km,sort,source,vstatus,entered_by,updated_by,verified_by,verified_at)
select p.id,v.n,v.c,v.m,v.km,v.s,'dreamananta.com - location advantage','verified','ayushruia1@gmail.com','ayushruia1@gmail.com','ayushruia1@gmail.com',now()
from rk.projects p join (values
 ('Madhyamgram Railway Station','Railway Station',9,3.2,1),
 ('Madhyamgram Metro (upcoming)','Metro Station',9,3.2,2),
 ('New Barrackpore Metro (upcoming)','Metro Station',3,null,3),
 ('BT College','School',4,null,4),
 ('Sudhir Memorial Institute','School',3,null,5),
 ('Narayana Multispeciality','Hospital',8,3.4,6),
 ('Icon Healthcare','Hospital',3,null,7),
 ('Heartland Hospital','Hospital',2,null,8),
 ('Star Mall','Shopping',9,null,9),
 ('More Super Market','Shopping',5,null,10),
 ('Doltala Bazar','Shopping',2,null,11)
) v(n,c,m,km,s) on p.name='Dream Ananta';

-- HIRA numbers (official HIRA register on rera.wb.gov.in)
update rk.projects set rera_note='HIRA/P/SOU/2018/000052 (Precinct I), HIRA/P/SOU/2018/000051 (Precinct II)', updated_at=now() where name='Dream World City';
update rk.projects set remarks=replace(remarks,'HIRA numbers seen on property portals only, not on the official site','HIRA numbers confirmed on the WB HIRA register') where name='Dream One';

insert into rk.changes (tbl,op,payload,status,proposed_by,reviewed_by,reviewed_at,reason)
values ('projects','update','{"research":"Exotica parking included, Valley covered 6L/6.5L, Why buy Exotica/Gurukul, Ananta premium specs + 11 nearby, World City HIRA"}','approved','ayushruia1@gmail.com','ayushruia1@gmail.com',now(),'Ayush 23 Nov');
commit;
