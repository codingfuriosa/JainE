/* GROK CONNECTOR: DOCUMENTS (31 Dec 2026). Grok may also search and read the document library, legal papers included.

   It gets the WORDS of a document (doc.documents.content_text), never the file: PAN, Aadhaar and account numbers inside the words are
   hidden by grok.mask, which cannot be done inside a PDF or a picture. The PAN Cards folder is left out completely.
   Files that have no words yet (scans not read, letterheads, case files, files on tasks) are only listed by name.

   The view grok.document_text has no comment, and a view without a comment cannot be reached by get_data. Only grok.doc() uses it. */
-- unchanged except the three new rules around it. Scanned papers write PAN with spaces ("ABCDE 1234F"), often after the word PAN and with
-- letters read wrongly, and account numbers in groups. Measured on the library: about 600 such PANs in 43 papers passed the old rules.
create or replace function grok.mask(t text) returns text language sql immutable parallel safe as $$
  select regexp_replace(regexp_replace(regexp_replace(
    regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace($1,
    '\m([0-9]{2})?[A-Z]{5}[0-9]{4}[A-Z]([0-9A-Z]{3})?\M', '[hidden]', 'gi'),
    '(?<![0-9])[2-9][0-9]{3}[ -][0-9]{4}[ -][0-9]{4}(?![0-9])', '[hidden]', 'g'),
    '(?<![0-9])(?!(0|91)?[6-9][0-9]{9}(?![0-9]))[0-9]{9,18}(?![0-9])', '[hidden]', 'g'),
    '(?<![0-9])([0-9][ ,.-]{1,2}){8,17}[0-9](?![0-9])', '[hidden]', 'g'),
    '\m(otp|password|passcode)\M(\s+is\s+|[^0-9A-Za-z]{1,5})\S+', '\1 [hidden]', 'gi'),
    '\m[A-Z]{5}[ .-]{0,2}[0-9]{4}[ .-]{0,2}[A-Z]\M', '[hidden]', 'g'),
    '(\mp\.? ?a\.? ?n\M\.?([[:space:].:,;()-]|no\M|number\M|card\M|is\M){0,12})[a-z0-9]{5}[ .-]{0,2}[0-9oils]{4}[ .-]{0,2}[a-z0-9]\M', '\1[hidden]', 'gi'),
    '(\m(a/c|account|acct)\M\.?[[:space:]]*(no|number|num)\M[^0-9A-Za-z]{0,6})[0-9][0-9 -]{6,22}[0-9]', '\1[hidden]', 'gi')
$$;

create or replace view grok.documents as
  select d.id as document_id, d.doc_no, grok.mask(d.title) as title, d.department, d.category, d.subcategory, d.doc_type, grok.mask(d.description) as description, grok.mask(d.file_name) as file_name, d.version, d.file_size,
         length(coalesce(d.content_text,''))>30 as can_be_read, d.uploaded_by, d.created_at, d.updated_at
  from doc.documents d where not (coalesce(d.category,'') ~* '\mpan cards?\M');
comment on view grok.documents is 'Documents|The document library: legal papers, litigation, land and title papers, permissions, RERA, brochures and forms. Use find_document to search the words and read_document to read one.';

create or replace view grok.document_text as
  select d.id as document_id, d.search_vector, d.content_text from doc.documents d where not (coalesce(d.category,'') ~* '\mpan cards?\M');
comment on view grok.document_text is null;

create or replace view grok.portal_documents as
  select p.name as project, d.folder, d.doc_type, grok.mask(d.title) as title, d.file_name, d.file_size, d.created_at
  from cust.project_documents d left join cust.projects p on p.id=d.project_id where d.deleted_at is null;
comment on view grok.portal_documents is 'Documents|Project documents that customers see in the portal (names only).';

create or replace view grok.case_files as
  select f.id as file_id, o.folder_name, o.sub_category, grok.mask(f.file_name) as file_name, f.content_type, f.size_bytes, f.uploaded_at, f.created_at
  from public.mis_case_files f left join public.mis_case_folders o on o.id=f.folder_id;
comment on view grok.case_files is 'Documents|Files kept in the legal case folders (names only).';

create or replace view grok.task_files as
  select f.id as file_id, f.task_id, t.title as task, grok.mask(f.file_name) as file_name, f.file_size, f.uploaded_by, f.created_at from acc.ptask_files f join grok.tasks t on t.task_id=f.task_id;
comment on view grok.task_files is 'Documents|Files attached to tasks (names only).';

revoke all on grok.documents, grok.document_text, grok.portal_documents, grok.case_files, grok.task_files from public, anon, authenticated;
grant select on grok.documents, grok.document_text, grok.portal_documents, grok.case_files, grok.task_files to grok_reader;

create or replace function grok.doc(p jsonb) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare
  part_size constant int := 25000; q text := btrim(coalesce(p->>'words','')); n int := least(greatest(coalesce((p->>'limit')::int,10),1),20);
  v_id bigint; v_part int := greatest(coalesce((p->>'part')::int,1),1); body text; r jsonb; w text;
begin
  if p->>'action'='find_document' then
    if length(q) not between 2 and 200 then raise exception 'Give 2 to 200 letters to search for'; end if;
    -- the search index also holds the hidden numbers, so it must not be possible to look for one
    if q <> grok.mask(q) or q ~ '[0-9]{9,}' then raise exception 'Searching by PAN, Aadhaar or account number is not allowed'; end if;
    w := lower((regexp_match(q,'[[:alnum:]]{3,}'))[1]);
    select coalesce(jsonb_agg(jsonb_build_object('document_id',x.document_id,'title',x.title,'department',x.department,'category',x.category,'can_be_read',x.can_be_read,'created_at',x.created_at,
        -- a piece around the first word; its two ends are cut off because a number broken there would not be recognised and hidden
        'piece', case when x.at>0 then (select substr(m, case when x.at>261 then 31 else 1 end, greatest(length(m) - case when x.at>261 then 30 else 0 end - case when length(x.content_text)>greatest(x.at-260,1)+619 then 30 else 0 end,0)) from grok.mask(substr(x.content_text,greatest(x.at-260,1),620)) m) end) order by x.rank desc, x.document_id desc),'[]') into r
      from (select d.document_id,d.title,d.department,d.category,d.can_be_read,d.created_at,t.content_text,h.rank,position(w in lower(coalesce(t.content_text,''))) as at
            from (select k.document_id, pg_catalog.ts_rank(k.search_vector,z.tsq) as rank from grok.document_text k, pg_catalog.websearch_to_tsquery('english',q) as z(tsq) where k.search_vector @@ z.tsq order by 2 desc, 1 desc limit n+1) h
            join grok.document_text t on t.document_id=h.document_id join grok.documents d on d.document_id=h.document_id order by h.rank desc, d.document_id desc limit n) x;
    return jsonb_build_object('rows',r,'more',(select count(*)>n from (select 1 from grok.document_text k where k.search_vector @@ pg_catalog.websearch_to_tsquery('english',q) limit n+1) c));
  end if;
  v_id := (p->>'document_id')::bigint;
  select to_jsonb(d) into r from grok.documents d where d.document_id=v_id;
  if r is null then raise exception 'No such document'; end if;
  -- the whole document is cleaned first and cut into parts after that, so no number can slip through at a cut
  select grok.mask(t.content_text) into body from grok.document_text t where t.document_id=v_id;
  if length(coalesce(body,''))<=30 then return r||jsonb_build_object('text',null,'note','This file has no readable words yet. Open it in JAIN-E.'); end if;
  return r||jsonb_build_object('part',v_part,'parts',ceil(length(body)::numeric/part_size)::int,'text',substr(body,(v_part-1)*part_size+1,part_size));
end $$;
grant create on schema grok to grok_reader;
alter function grok.doc(jsonb) owner to grok_reader;
revoke all on function grok.doc(jsonb) from public, anon, authenticated;

-- unchanged except: lists without a comment are not shown and cannot be read
alter function grok.read(jsonb) owner to postgres;
create or replace function grok.read(p jsonb) returns jsonb language plpgsql stable security definer set search_path to '' set timezone to 'Asia/Kolkata' as $$
declare
  act text := p->>'action'; rel oid; rname text; sel text[] := '{}'; names text[] := '{}'; grp text[] := '{}'; cond text[] := '{}';
  f jsonb; m jsonb; x text; e text; typ text; op text; nm text; ord text; q text; rows jsonb; n int := least(greatest(coalesce((p->>'limit')::int,50),1),200);
  grouped boolean;
begin
  if act='list' then
    return (select jsonb_agg(jsonb_build_object('data',c.relname,'group',split_part(d,'|',1),'about',split_part(d,'|',2)) order by c.oid)
      from pg_catalog.pg_class c, lateral (select pg_catalog.obj_description(c.oid,'pg_class') d) z where c.relnamespace='grok'::regnamespace and c.relkind='v' and d is not null);
  end if;
  select c.oid, c.relname into rel, rname from pg_catalog.pg_class c where c.relnamespace='grok'::regnamespace and c.relkind='v' and c.relname=p->>'data' and pg_catalog.obj_description(c.oid,'pg_class') is not null;
  if rel is null then raise exception 'No such list: %. Use list_data to see what is available.', left(coalesce(p->>'data','(empty)'),80); end if;
  if act='describe' then
    return jsonb_build_object('data',rname,'about',split_part(pg_catalog.obj_description(rel,'pg_class'),'|',2),'columns',
      (select jsonb_agg(a.attname||' ('||pg_catalog.format_type(a.atttypid,null)||')' order by a.attnum) from pg_catalog.pg_attribute a where a.attrelid=rel and a.attnum>0 and not a.attisdropped));
  end if;
  if act is distinct from 'get' then raise exception 'Unknown action'; end if;

  if jsonb_array_length(coalesce(p->'filters','[]'))>20 or jsonb_array_length(coalesce(p->'measures','[]'))>10 or jsonb_array_length(coalesce(p->'group_by','[]'))>5 then
    raise exception 'Too many filters, measures or groups'; end if;
  grouped := jsonb_array_length(coalesce(p->'measures','[]'))>0 or jsonb_array_length(coalesce(p->'group_by','[]'))>0;
  if grouped then
    for x in select jsonb_array_elements_text(coalesce(p->'group_by','[]')) loop
      e := grok.col(rel,x); nm := replace(x,':','_'); grp := grp||e; sel := sel||format('%s as %I',e,nm); names := names||nm;
    end loop;
    for m in select jsonb_array_elements(case when jsonb_array_length(coalesce(p->'measures','[]'))=0 then '[{"fn":"count"}]'::jsonb else p->'measures' end) loop
      op := m->>'fn';
      if op='count' then e := 'count(*)'; nm := 'count';
      elsif op='count_distinct' then e := format('count(distinct %s)', grok.col(rel,m->>'column')); nm := 'distinct_'||(m->>'column');
      elsif op in ('sum','avg','min','max') then e := format('%s(%s)', op, grok.col(rel,m->>'column')); if op='avg' then e := format('round((%s)::numeric,2)',e); end if; nm := op||'_'||(m->>'column');
      else raise exception 'Unknown measure: use count, count_distinct, sum, avg, min or max'; end if;
      nm := replace(nm,':','_'); if nm = any(names) then continue; end if;
      sel := sel||format('%s as %I',e,nm); names := names||nm;
    end loop;
  else
    for x in select jsonb_array_elements_text(coalesce(nullif(p->'columns','[]'::jsonb),(select jsonb_agg(a.attname order by a.attnum) from pg_catalog.pg_attribute a
               where a.attrelid=rel and a.attnum>0 and not a.attisdropped and a.attname not in ('transcript','body','content','description')))) loop
      e := grok.col(rel,x); nm := replace(x,':','_'); if nm = any(names) then continue; end if;
      sel := sel||format('%s as %I',e,nm); names := names||nm;
    end loop;
  end if;

  for f in select jsonb_array_elements(coalesce(p->'filters','[]')) loop
    e := grok.col(rel,f->>'column'); op := f->>'op';
    select case when f->>'column' ~ '^(day|week|month|year):' then 'date' else pg_catalog.format_type(a.atttypid,null) end into typ
      from pg_catalog.pg_attribute a where a.attrelid=rel and a.attname=regexp_replace(f->>'column','^(day|week|month|year):','');
    if op in ('=','<','<=','>','>=') then cond := cond||format('%s %s %L::%s', e, op, f->>'value', typ);
    elsif op='!=' then cond := cond||format('%s is distinct from %L::%s', e, f->>'value', typ);
    elsif op='contains' then cond := cond||format('%s::text ilike %L', e, '%'||replace(replace(replace(coalesce(f->>'value',''),'\','\\'),'%','\%'),'_','\_')||'%');
    elsif op='in' then
      if jsonb_typeof(f->'value') is distinct from 'array' or jsonb_array_length(f->'value') not between 1 and 100 then raise exception '"in" needs a list of 1 to 100 values'; end if;
      cond := cond||format('%s in (%s)', e, (select string_agg(format('%L::%s',v,typ),',') from jsonb_array_elements_text(f->'value') v));
    elsif op='is_null' then cond := cond||format('%s is null', e);
    elsif op='not_null' then cond := cond||format('%s is not null', e);
    else raise exception 'Unknown filter: use =, !=, <, <=, >, >=, contains, in, is_null or not_null'; end if;
  end loop;

  x := nullif(p->>'order_by','');
  if x is null then ord := case when grouped then '1' else null end;
  elsif replace(x,':','_') = any(names) then ord := format('%I', replace(x,':','_'));
  elsif grouped then raise exception 'order_by must be one of: %', array_to_string(names,', ');
  else ord := grok.col(rel,x); end if;
  q := format('select %s from grok.%I%s%s%s limit %s offset %s', array_to_string(sel,', '), rname,
    case when cardinality(cond)>0 then ' where '||array_to_string(cond,' and ') else '' end,
    case when cardinality(grp)>0 then ' group by '||array_to_string(grp,', ') else '' end,
    case when ord is not null then ' order by '||ord||case when (p->>'desc')::boolean then ' desc nulls last' else ' asc nulls last' end else '' end,
    n+1, least(greatest(coalesce((p->>'offset')::int,0),0),100000));
  execute 'select coalesce(jsonb_agg(t),''[]'') from ('||q||') t' into rows;
  return jsonb_build_object('data',rname,'rows',case when jsonb_array_length(rows)>n then rows - n else rows end,'more',jsonb_array_length(rows)>n);
end $$;
alter function grok.read(jsonb) owner to grok_reader;
revoke create on schema grok from grok_reader;
revoke all on function grok.read(jsonb) from public, anon, authenticated;

-- unchanged except: the two document questions go to grok.doc
create or replace function acc.connector_call(p_access text, p_args jsonb) returns jsonb language plpgsql security definer set search_path to '' as $$
declare g acc.connector_grants; r jsonb; err text; t timestamptz := clock_timestamp();
begin
  select * into g from acc.connector_grants where access_hash=p_access and access_until>now() and stopped_at is null;
  if g.id is null or not acc.connector_is_super(g.approved_by) then return jsonb_build_object('denied',true); end if;
  if p_args is null then return jsonb_build_object('ok',true); end if;
  if (select count(*) from acc.connector_log where grant_id=g.id and at>now()-interval '1 minute')>=60 then return jsonb_build_object('error','Too many questions in one minute. Wait a little and try again.'); end if;
  begin r := case when p_args->>'action' in ('find_document','read_document') then grok.doc(p_args) else grok.read(p_args) end; exception when others then err := left(sqlerrm,300); end;
  insert into acc.connector_log(grant_id,action,args,row_count,ms,error)
    values (g.id, left(coalesce(p_args->>'action','?'),20), case when length(p_args::text)<4000 then p_args - 'action' end, jsonb_array_length(r->'rows'), extract(milliseconds from clock_timestamp()-t)::int, err);
  update acc.connector_grants set last_used_at=now() where id=g.id;
  return case when err is null then jsonb_build_object('result',r) else jsonb_build_object('error',err) end;
end $$;
-- unchanged except: lists without a comment are left out
create or replace function acc.connector_status() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not app.is_superadmin() then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'connections',(select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',c.client_name,'approved_by',g.approved_by,'created_at',g.created_at,'last_used_at',g.last_used_at,'stopped_at',g.stopped_at,
        'on',g.stopped_at is null and g.refresh_until>now(),'questions',(select count(*) from acc.connector_log l where l.grant_id=g.id)) order by g.id desc),'[]') from acc.connector_grants g join acc.connector_clients c using (client_id)),
    'log',(select coalesce(jsonb_agg(x order by x.at desc),'[]') from (select l.at,l.action,l.args,l.row_count,l.error from acc.connector_log l order by l.id desc limit 50) x),
    'lists',(select jsonb_object_agg(z.g,z.n) from (select split_part(obj_description(k.oid,'pg_class'),'|',1) g, jsonb_agg(replace(k.relname,'_',' ') order by k.oid) n from pg_catalog.pg_class k where k.relnamespace='grok'::regnamespace and k.relkind='v' and obj_description(k.oid,'pg_class') is not null group by 1) z));
end $$;

notify pgrst, 'reload schema';
