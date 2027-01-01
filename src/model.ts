export type City = {id:string;name:string;localities:string[];active:boolean;state?:string}
export type Sport = {id:string;name:string;icon:string;image:string;default_slots:number;levels:string[];active:boolean;description?:string}
import type { Coordinates } from './maps-sdk'
import { displayTimezone, type SavedPreferences } from './settings-preferences'

export type Venue = Coordinates & {id:string;name:string;city_id:string;city_name:string;locality:string;address:string;rate:number|null;opening:string|null;closing:string|null;amenities:string;active:boolean;description?:string;website?:string|null;contact_phone?:string|null;bookable?:boolean;google_coordinates_expires_at?:string|null;sports:string[];images:string[]}
export type Match = Coordinates & {
 id:string;title:string;sport_id:string;sport_name:string;venue_id:string;venue_name:string;host_id:string|null;host_name:string;
 description:string;starts_at:string;ends_at:string;skill:string;capacity:number;filled:number;price:number;beginner:boolean;newcomer:boolean;
 waitlist:boolean;equipment:string;rules:string;cancellation:string;status:string;published_at:string|null;
 city_id:string;city_name:string;locality:string;address:string;image:string;rejection?:string;existing?:number;venue_cost?:number;host_playing?:boolean;participants?:Player[];
}
export type Player = {id:string;name:string;avatar?:string;attended?:boolean|null;profile_visible?:boolean}
export type Pool = {id:string;name:string;sport_id:string;sport_name:string;venue_id:string;venue_name:string;locality:string;city_id:string;city_name:string;starts_at:string;skill:string;capacity:number;filled:number;active:boolean;assigned_match:string|null;image:string;members?:{id:string;name:string;availability:string[]}[]}
export type User = {id:string;email:string;name:string;full_name?:string|null;role:string;city_id:string|null;locality:string;avatar:string|null;bio:string;newcomer:boolean;onboarded:boolean;public_profile:boolean;verified:boolean;created_at:string;theme_preference:'light'|'dark'|'system'|null;settings?:SavedPreferences}
export type Preference = {sport_id:string;level:string;name?:string}
export type Profile = User & {availability?:string[];sports:Preference[];notifications?:boolean;played:number;joined:number;hosted:number;preferred_localities?:string[];favourite_sport?:string|null;has_password?:boolean;blocks:{blocked_id:string;name:string}[]}
export type Notice = {id:string;title:string;body:string;href:string;kind?:string;reference_id?:string|null;read_at:string|null;created_at:string}
export type Announcement = Pick<Notice,'id'|'title'|'body'|'created_at'>
export type Catalog = {cities:City[];sports:Sport[];venues:Venue[];matches:Match[]}
type Id = {id:string}
export type Personal = {saved:Id[];favourites:Id[];joined:Id[];waiting:Id[];pools:Id[];unread:number;notifications:Notice[];announcements:Announcement[]}
export const availability = ['Morning','Afternoon','Evening','Weekdays','Weekends']
export const levels = ['Beginner','Intermediate','Advanced','Casual']
export const reportCategories=['Inappropriate behaviour','Fake match','Spam','Harassment','Incorrect venue details','Fraudulent activity','Other issue']
const tz='Asia/Kolkata'
let display:SavedPreferences['general']
export function setDisplayPreferences(settings:SavedPreferences['general']){display=settings}
const userDisplay=()=>typeof window!=='undefined'&&!window.location.pathname.startsWith('/admin')?display:undefined
export const userTimezone=()=>userDisplay()?displayTimezone(userDisplay()?.automaticTimezone):tz
export const today = () => dayKey(new Date().toISOString())
export const dayKey = (date:string) => new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(date))
export const discoveryDay = (date:string) => new Intl.DateTimeFormat('en-CA',{timeZone:userTimezone(),year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(date))
export function dateText(date:string){
 const style=userDisplay()?.date
 if(style==='iso')return discoveryDay(date)
 if(style==='dmy')return new Intl.DateTimeFormat('en-GB',{timeZone:userTimezone(),day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(date))
 return new Intl.DateTimeFormat('en-IN',{timeZone:userTimezone(),weekday:'short',day:'numeric',month:'short'}).format(new Date(date))
}
export const timeText = (date:string) => new Intl.DateTimeFormat('en-IN',{timeZone:userTimezone(),hour:'numeric',minute:'2-digit',hourCycle:userDisplay()?.clock==='24'?'h23':'h12'}).format(new Date(date))
export const timeKey = (date:string) => new Intl.DateTimeFormat('en-GB',{timeZone:tz,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(date))
export const timeRange = (match:Match) => timeText(match.starts_at)+' – '+timeText(match.ends_at)
export const money=(amount:number) => amount?'₹'+amount.toLocaleString('en-IN'):'Free'
export const venueRate=(venue:Pick<Venue,'rate'>)=>venue.rate===null?'Rate unconfirmed':venue.rate===0?'Free':money(venue.rate)+' / hour'
export const venueHours=(venue:Pick<Venue,'opening'|'closing'>)=>venue.opening&&venue.closing?venue.opening+'–'+venue.closing:'Hours unconfirmed'
export const venueOpen=(venue:Pick<Venue,'opening'|'closing'>,time:string)=>Boolean(venue.opening&&venue.closing&&venue.opening<=time&&venue.closing>time)
export const slots = (item:{capacity:number;filled:number}) => Math.max(0,item.capacity-item.filled)
export const isUpcoming = (match:Match) => match.status==='approved' && +new Date(match.starts_at)>Date.now()
export function status(match:Match) {
  if (match.status!=='approved') return ({pending:'Pending approval',completed:'Completed',cancelled:'Cancelled',rejected:'Rejected'})[match.status]??match.status
  if (+new Date(match.ends_at)<Date.now()) return 'Completed'
  if (+new Date(match.starts_at)<=Date.now()) return 'Live'
  return slots(match)===0?'Full':slots(match)<=3?'Filling fast':'Open'
}
export const directions=(address:string) => 'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(address)
export const belongs=(list:Id[]|undefined,id:string) => Boolean(list?.some(item=>item.id===id))
export function downloadCalendar(match:Match) {
 const escape=(value:string)=>value.replaceAll('\\','\\\\').replaceAll('\n','\\n').replaceAll(';','\\;').replaceAll(',','\\,')
 const stamp=(date:string)=>new Date(date).toISOString().replace(/[-:]|\.\d{3}/g,'')
 const data=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//SlotIn//Match//EN','BEGIN:VEVENT','UID:'+match.id+'@slotin',
 'DTSTAMP:'+stamp(new Date().toISOString()),'DTSTART:'+stamp(match.starts_at),'DTEND:'+stamp(match.ends_at),
 'SUMMARY:'+escape(match.title),'LOCATION:'+escape(match.venue_name+', '+match.address),'END:VEVENT','END:VCALENDAR'].join('\r\n')
 const url=URL.createObjectURL(new Blob([data],{type:'text/calendar'}))
 const link=document.createElement('a')
 link.href=url
 link.download='slotin-'+match.id+'.ics'
 link.click()
 setTimeout(()=>URL.revokeObjectURL(url),2000)
}
export function pointScore(match:Match,profile?:Profile) {
  const sport=profile?.sports.find(item=>item.sport_id===match.sport_id)
  const part=+timeKey(match.starts_at).slice(0,2)
  const weekend=[0,6].includes(new Date(dayKey(match.starts_at)+'T12:00:00').getDay())
  return Number(match.city_id===profile?.city_id)*10+Number(Boolean(sport))*8+
    Number(match.locality===profile?.locality)*6+Number(sport?.level===match.skill)*4+
    Number(Boolean(profile?.availability?.includes(part<12?'Morning':part<16?'Afternoon':'Evening')))*3+
    Number(Boolean(profile?.availability?.includes(weekend?'Weekends':'Weekdays')))*2+Number(slots(match)>0)*4
}
