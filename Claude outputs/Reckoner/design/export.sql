select jsonb_agg(jsonb_build_object(
  'p', to_jsonb(p) - 'entered_by' - 'updated_by' - 'verified_by',
  'loc', (select coalesce(jsonb_agg(to_jsonb(x) order by x.entered_at),'[]') from rk.locations x where x.project_id=p.id and not x.archived and x.vstatus not in ('na','rejected')),
  'cfg', (select coalesce(jsonb_agg(to_jsonb(x) order by x.sort, x.name),'[]') from rk.configurations x where x.project_id=p.id and not x.archived and x.vstatus not in ('na','rejected')),
  'chg', (select coalesce(jsonb_agg(to_jsonb(x) order by x.sort),'[]') from rk.charges x where x.project_id=p.id and not x.archived and x.vstatus not in ('na','rejected')),
  'plan', (select coalesce(jsonb_agg(to_jsonb(x) order by x.sort),'[]') from rk.payment_plans x where x.project_id=p.id and not x.archived and x.vstatus not in ('na','rejected')),
  'off', (select coalesce(jsonb_agg(to_jsonb(x)),'[]') from rk.offers x where x.project_id=p.id and not x.archived and x.vstatus not in ('na','rejected')),
  'units', (select coalesce(jsonb_agg(to_jsonb(x)),'[]') from rk.units x where x.project_id=p.id and not x.archived and x.vstatus not in ('na','rejected') and not rk.unit_booked(x.project_id, x.unit_no, x.tower)),
  'am', (select coalesce(jsonb_agg(to_jsonb(x) order by x.sort, x.name),'[]') from rk.amenities x where x.project_id=p.id and not x.archived and x.vstatus not in ('na','rejected')),
  'lm', (select coalesce(jsonb_agg(to_jsonb(x) order by x.sort),'[]') from rk.landmarks x where x.project_id=p.id and not x.archived and x.vstatus not in ('na','rejected')),
  'notes', (select coalesce(jsonb_agg(to_jsonb(x) order by x.sort),'[]') from rk.sales_notes x where x.project_id=p.id and not x.archived and x.vstatus not in ('na','rejected')),
  'bank', (select coalesce(jsonb_agg(to_jsonb(x)),'[]') from rk.bank_approvals x where x.project_id=p.id and not x.archived and x.vstatus not in ('na','rejected'))
)) as data
from rk.projects p where not p.archived;
