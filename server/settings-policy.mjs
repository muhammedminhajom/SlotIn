import { first } from './db.mjs'
import defaults from './settings-defaults.json' with {type:'json'}

export function mergePreferences(stored) {
  return Object.fromEntries(Object.entries(defaults).map(([section,fields])=>[section,{...fields,...stored?.[section]}]))
}

export async function notificationPolicy(db,userId) {
  const record=await first(db,`SELECT p.deactivated_at,u.notifications,s.preferences->'notifications' AS settings
    FROM profiles p LEFT JOIN user_preferences u ON u.user_id=p.id LEFT JOIN user_settings s ON s.user_id=p.id WHERE p.id=$1`,[userId])
  if (!record || record.deactivated_at) return null
  return {...defaults.notifications,...record.settings,app:record.notifications??true}
}

const categories={
  announcement:'announcements', pool_joined:'pool_joined', pool_assigned:'pool_assigned',
  match_edited:'match_rescheduled', venue_updated:'venue_changed'
}
const essential=new Set(['account_warning','welcome','admin_test','venue_request_review'])
const security=new Set(['new_device','password_changed','email_changed'])

export function notificationEnabled(preferences,channel,kind,minutes) {
  if (!preferences) return false
  if (channel==='app'&&kind==='venue_request_update') return true
  if (essential.has(kind)) return true
  const category=categories[kind]??kind
  if (security.has(kind)) return preferences[category]
  return preferences[channel] && !preferences.muted && preferences[category]!==false &&
    (kind!=='reminder'||minutes==null||preferences.reminders.includes(minutes))
}

export function quietUntil(preferences, now=new Date()) {
  if (!preferences.quiet||preferences.start===preferences.end) return null
  const formatter=new Intl.DateTimeFormat('en-GB',{timeZone:preferences.timezone,weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  function quietAt(time) {
    const parts=Object.fromEntries(formatter.formatToParts(time).map(part=>[part.type,part.value]))
    const day=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].indexOf(parts.weekday)+1
    const timeOfDay=parts.hour+':'+parts.minute
    const {start,end,days}=preferences
    if (start<end) return days.includes(day)&&timeOfDay>=start&&timeOfDay<end
    return timeOfDay>=start&&days.includes(day)||timeOfDay<end&&days.includes(day===1?7:day-1)
  }
  if (!quietAt(now)) return null
  let time=Math.floor(+now/60000)*60000
  // Resolve the end in the recipient's timezone, including daylight-saving changes.
  do { time+=60000 } while (quietAt(time))
  return new Date(time)
}

export function deliverAfter(preferences,kind,now) {
  return essential.has(kind)||security.has(kind)||kind==='venue_request_update'?null:quietUntil(preferences,now)
}

export const identityVisible=(profile,settings,member=false)=>`NOT ${profile}.suspended AND ${profile}.deactivated_at IS NULL AND
  (COALESCE(${settings}.preferences#>>'{privacy,visibility}',CASE WHEN ${profile}.public_profile THEN 'everyone' ELSE 'private' END)='everyone'
  ${member?"OR "+settings+".preferences#>>'{privacy,visibility}'='participants'":''})`
export const avatarVisible=(settings)=>`COALESCE(${settings}.preferences#>>'{privacy,avatar}','true')='true'`
