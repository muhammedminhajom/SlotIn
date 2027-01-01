import { z } from 'zod'
import { first, rows } from './db.mjs'
import { fail } from './http.mjs'

const range=z.object({from:z.iso.date().optional(),to:z.iso.date().optional()})
const lower=(column)=>`($1::date IS NULL OR ${column}>=($1::date::timestamp AT TIME ZONE 'Asia/Kolkata'))`
const upper=(column)=>`($2::date IS NULL OR ${column}<(($2::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata'))`
const within=(column)=>lower(column)+' AND '+upper(column)
const selectedMatches=`SELECT m.* FROM matches m WHERE ${within('m.starts_at')}`

export async function adminMetrics(db,query) {
  const {from,to}=range.parse(query)
  if (from&&to&&from>to) fail(400,'The start date must be on or before the end date.')
  const dates=[from??null,to??null]
  const [totals,sports,cities,activity,hours,timeline]=await Promise.all([
    first(db,`WITH active_window AS (${selectedMatches}), counts AS (
      SELECT m.*, (SELECT count(*)::int FROM match_participants p WHERE p.match_id=m.id AND p.status='confirmed') AS confirmed, (SELECT count(*)::int FROM match_confirmed_slots s WHERE s.match_id=m.id) AS filled FROM active_window m
    ), registrations AS (
      SELECT p.* FROM profiles p JOIN user_roles u ON p.id=u.user_id WHERE u.role='user' AND ${within('p.created_at')}
    )
    SELECT (SELECT count(*)::int FROM registrations) AS users,
      (SELECT count(*)::int FROM registrations WHERE NOT suspended AND deactivated_at IS NULL AND onboarded) AS active_users,
      (SELECT count(*)::int FROM counts) AS matches,
      (SELECT count(*)::int FROM counts WHERE status='pending') AS pending,
      (SELECT count(*)::int FROM counts WHERE status='approved' AND starts_at>now()) AS upcoming,
      (SELECT count(*)::int FROM counts WHERE status='completed' OR (status='approved' AND ends_at<=now())) AS completed,
      (SELECT coalesce(sum(confirmed),0)::int FROM counts) AS participants,
      (SELECT count(*)::int FROM venues WHERE ${within('created_at')}) AS venues,
      (SELECT count(*)::int FROM sports_categories WHERE ${within('created_at')}) AS categories,
      (SELECT count(*)::int FROM registrations WHERE newcomer) AS newcomers,
      (SELECT count(*)::int FROM reports WHERE status IN ('open','reviewing') AND ${within('created_at')}) AS reports,
      (SELECT coalesce(round(avg(filled*100.0/capacity),1),0)::float8 FROM counts WHERE status IN ('approved','completed')) AS fill_rate`,dates),
    rows(db,`SELECT s.name,count(m.id)::int AS count FROM sports_categories s LEFT JOIN (${selectedMatches}) m ON m.sport_id=s.id
      GROUP BY s.name ORDER BY count DESC,s.name`,dates),
    rows(db,`SELECT c.name,count(p.id)::int AS count FROM cities c LEFT JOIN profiles p ON p.city_id=c.id AND p.newcomer
      AND ${within('p.created_at')} GROUP BY c.name ORDER BY count DESC,c.name`,dates),
    rows(db,`SELECT action,target,created_at FROM admin_activity_logs WHERE ${within('created_at')} ORDER BY id DESC LIMIT 12`,dates),
    rows(db,`SELECT extract(hour from starts_at AT TIME ZONE 'Asia/Kolkata')::int AS "hour",count(*)::int AS count
      FROM (${selectedMatches}) m GROUP BY 1 ORDER BY 1`,dates),
    rows(db,`SELECT day::text,sum(matches)::int AS matches,sum(registrations)::int AS registrations FROM (
      SELECT (starts_at AT TIME ZONE 'Asia/Kolkata')::date AS day,1 AS matches,0 AS registrations FROM (${selectedMatches}) m
      UNION ALL
      SELECT (p.created_at AT TIME ZONE 'Asia/Kolkata')::date,0,1 FROM profiles p JOIN user_roles r ON r.user_id=p.id
      WHERE r.role='user' AND ${within('p.created_at')}
    ) events GROUP BY day ORDER BY day DESC LIMIT 31`,dates)
  ])
  return {totals,sports,cities,activity,hours,timeline:timeline.reverse()}
}
