import type { Coordinates } from './maps-sdk'
import { dayKey } from './model'

export type SlotStatus='available'|'booked'|'closed'
export type Hours={weekday:number;opens_minute:number;closes_minute:number}
export type Facility={
 id:string;venue_id:string;venue_name:string;name:string;facility_type:string;city_name:string;
 locality:string;address:string;image:string|null;photo:string|null;sports:string[];hourly_rate:number;
 cancellation_minutes:number;available:number;active:boolean;
}
export type BookingRecord=Coordinates & {
 id:string;facility_id:string;facility_name:string;venue_name:string;venue_id:string;address:string;locality:string;city_name:string;
 starts_at:string;ends_at:string;total_paise:number;cancellation_minutes:number;cancellation_reason:string|null;
 status:'upcoming'|'completed'|'cancelled';payment_status:'paid'|'unpaid'|'not_required';can_cancel:boolean;
 source:'player'|'offline';player_name?:string;player_email?:string;
}
export const bookingStatuses={upcoming:'Upcoming',completed:'Completed',cancelled:'Cancelled'}
export const paymentStatuses={paid:'Paid at venue',unpaid:'Unpaid',not_required:'No payment required'}
export const bookingStatusTone={upcoming:'good',completed:'neutral',cancelled:'danger'}
export const paymentStatusTone={paid:'good',unpaid:'warm',not_required:'neutral'}
export const facilityTypes=['football turf','box cricket turf','badminton court','tennis court','basketball court']
export const facilityTypeText=(type:string)=>type.charAt(0).toUpperCase()+type.slice(1)
export const inr=(paise:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:0,maximumFractionDigits:2}).format(paise/100)
export const bookingDate=(date:string)=>new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'full'}).format(new Date(date))
export const bookingTime=(date:string)=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit'}).format(new Date(date))
export const bookingRange=(from:string,to:string)=>bookingTime(from)+'–'+bookingTime(to)+' IST'
export const maxBookingDate=()=>dayKey(new Date(Date.now()+90*86400000).toISOString())
export const clock=(minute:number)=>String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0')
export function durationText(minutes:number) {
 const whole=Math.floor(minutes/60)
 const part=minutes%60
 return [whole?whole+(whole===1?' hour':' hours'):'',part?part+' min':''].filter(Boolean).join(' ')
}
export const policyText=(minutes:number)=>minutes?'Cancel up to '+durationText(minutes)+' before the start time.':'Cancel any time before the start time.'
export function availableDurations(slots:SlotStatus[],start:number) {
 const lengths:number[]=[]
 for(let i=start/30;i<slots.length&&slots[i]==='available';i++)lengths.push((i-start/30+1)*30)
 return lengths
}
