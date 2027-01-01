import { useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { api, ApiError, useData, useStore } from './state'
import { Directions, Empty, ErrorBox, Header, Modal, Skeleton, useAction } from './ui'
import { today } from './model'
import { availableDurations, bookingDate, bookingRange, bookingStatuses, bookingStatusTone, clock, durationText, facilityTypeText, inr, maxBookingDate, paymentStatuses, paymentStatusTone, policyText, type BookingRecord, type Facility, type SlotStatus } from './booking-model'
import './booking.css'

export function Booking() {
 const {catalog}=useStore()
 const [params,setParams]=useSearchParams()
 const date=params.get('date')||today()
 const venue=catalog?.venues.find(item=>item.id===params.get('venue'))
 const {data,error,reload}=useData<{facilities:Facility[];types:string[]}>('/bookings/facilities?'+params)
 const [types,setTypes]=useState<string[]>([])
 const options=data?.types??types
 return <div className="wrap page stack">
  <Header title={venue?'Book at '+venue.name:'Book a sports facility'} action={<Link className="btn btn-outline" to="/booking/mine">My Bookings</Link>}/>
  <form key={params.toString()} className="surface booking-filters" onSubmit={event=>{
   event.preventDefault()
   const filters=new URLSearchParams()
   new FormData(event.currentTarget).forEach((value,name)=>{if(value)filters.set(name,String(value))})
   if(params.has('venue'))filters.set('venue',params.get('venue')!)
   setTypes(options)
   setParams(filters)
  }}>
   <label>City<select name="city" defaultValue={params.get('city')??''}><option value="">All cities</option>{catalog?.cities.map(city=><option key={city.id} value={city.id}>{city.name}</option>)}</select></label>
   <label>Sport<select name="sport" defaultValue={params.get('sport')??''}><option value="">All sports</option>{catalog?.sports.map(sport=><option key={sport.id} value={sport.id}>{sport.name}</option>)}</select></label>
   <label>Facility type<select name="type" defaultValue={params.get('type')??''}><option value="">All types</option>{[...new Set([...options,...(params.get('type')?[params.get('type')!]:[])])].map(type=><option key={type} value={type}>{facilityTypeText(type)}</option>)}</select></label>
   <label>Date (IST)<input name="date" type="date" required min={today()} max={maxBookingDate()} defaultValue={date}/></label>
   <label>Maximum hourly rate (INR)<input name="max_rate" type="number" min="0" max="1000000" step="1" defaultValue={params.get('max_rate')??''}/></label>
   <div className="button-row"><button className="btn btn-primary">Search facilities</button><Link className="text-link" to="/booking">Clear filters</Link></div>
  </form>
  <ErrorBox message={error} retry={reload}/>
  {data?data.facilities.length?<div className="card-grid">{data.facilities.map(facility=><article className="surface booking-card" key={facility.id}>
   <img src={facility.image??catalog?.sports.find(sport=>facility.sports.includes(sport.id))?.image??'/media/community.webp'} alt="" loading="lazy"/>
   <div className="stack"><p className="tag">{facilityTypeText(facility.facility_type)}</p><h2>{facility.name}</h2>
    <p><Link className="text-link" to={'/venues/'+facility.venue_id}>{facility.venue_name}</Link><br/>{facility.locality}, {facility.city_name}</p>
    <p>{facility.sports.map(id=>catalog?.sports.find(sport=>sport.id===id)?.name??id).join(', ')}</p>
    <strong>{inr(facility.hourly_rate*100)} / hour</strong><p>{facility.available?facility.available+' available half-hour slots':'No available times on this date'}</p>
    <Link className="btn btn-primary" to={'/booking/'+facility.id+'?date='+date} aria-label={'View times for '+facility.name}>View times</Link>
   </div>
  </article>)}</div>:<Empty title="No facilities match your search" body="Change your filters or browse venue details for direct contact options." action={<Link className="btn btn-outline" to="/venues">Browse venues</Link>}/>:!error&&<Skeleton/>}
 </div>
}

export function FacilityBooking() {
 const {id}=useParams()
 const [params,setParams]=useSearchParams()
 const {catalog,user,loaded,restricted,notify,refresh}=useStore()
 const location=useLocation()
 const navigate=useNavigate()
 const date=params.get('date')||today()
 const path='/bookings/facilities/'+id+'?date='+encodeURIComponent(date)
 const {data,error,reload}=useData<{date:string;facility:Facility&{availability:SlotStatus[]}}>(path)
 const [failure,setFailure]=useState('')
 const [busy,setBusy]=useState(false)
 const pending=useRef(false)
 const retry=useRef<{key:string;id:string}|null>(null)
 const start=params.has('start')?Number(params.get('start')):-1
 const duration=Number(params.get('duration')??30)
 const facility=data?.facility
 const durations=facility&&Number.isInteger(start)&&start>=0&&start%30===0?availableDurations(facility.availability,start):[]
 const valid=durations.includes(duration)
 const returnTo='?next='+encodeURIComponent(location.pathname+location.search)
 function change(next:Record<string,string>) {
  setFailure('')
  setParams(next,{replace:true})
 }
 async function confirm() {
  if(!facility||!valid||pending.current||!loaded)return
  if(!user){navigate(restricted?'/account-restricted':'/login'+returnTo);return}
  if(!user.onboarded){navigate('/onboarding'+returnTo);return}
  const quote={facility:id,date,start,duration,total_paise:facility.hourly_rate*100*duration/60,cancellation_minutes:facility.cancellation_minutes}
  const key=JSON.stringify(quote)
  if(retry.current?.key!==key)retry.current={key,id:crypto.randomUUID()}
  pending.current=true
  setBusy(true)
  setFailure('')
  try {
   const booking=await api<{id:string}>('/bookings/reservations','POST',{id:retry.current.id,...quote})
   window.dispatchEvent(new Event('slotin:bookings'))
   void refresh()
   notify('Booking confirmed')
   navigate('/booking/mine?confirmed='+booking.id)
  } catch(cause) {
   setFailure((cause as Error).message)
   if(cause instanceof ApiError&&cause.status===409)reload()
   if(cause instanceof ApiError&&cause.status===401)navigate('/login'+returnTo)
  } finally {pending.current=false;setBusy(false)}
 }
 return <div className="wrap page stack">
  <Link className="text-link" to={'/booking?'+new URLSearchParams({date,...(facility?{venue:facility.venue_id}:{})})}><ArrowLeft size={17}/> Browse facilities</Link>
  <ErrorBox message={error} retry={reload}/>
  {facility?<><Header title={facility.name} description={facilityTypeText(facility.facility_type)+' · '+facility.venue_name}/>
   <div className="booking-detail">
    <section className="surface stack">
     <p>{facility.address} · {facility.locality}, {facility.city_name}</p>
     <p>{facility.sports.map(id=>catalog?.sports.find(sport=>sport.id===id)?.name??id).join(', ')} · <strong>{inr(facility.hourly_rate*100)} / hour</strong></p>
     <label>Booking date (IST)<input type="date" value={date} min={today()} max={maxBookingDate()} onChange={event=>{if(event.target.value)change({date:event.target.value})}}/></label>
     <h2>Start time (IST)</h2>
     <div className="chips booking-legend"><span className="tag">Available</span><span className="tag booked">Booked</span><span className="tag closed">Closed</span></div>
     <div className="booking-slots">
      {facility.availability.map((status,index)=>{
       const minute=index*30
       const label=clock(minute)+' '+status
       return status==='available'?<button key={minute} className={'booking-slot '+status} type="button" aria-label={label}
        aria-pressed={start===minute} onClick={()=>change({date,start:String(minute),duration:'30'})}>{clock(minute)}</button>:
        <span key={minute} className={'booking-slot '+status}>{clock(minute)} <small>{status==='booked'?'Booked':'Closed'}</small></span>
      })}
     </div>
    </section>
    <aside className="surface stack booking-review">
     <h2>Review booking</h2>
     {start>=0&&!valid&&<p className="error" role="status">This selection is unavailable. Choose an available start time and duration.</p>}
     {valid?<><label>Duration<select aria-label="Duration" value={duration} onChange={event=>change({date,start:String(start),duration:event.target.value})}>{durations.map(length=><option value={length} key={length}>{durationText(length)}</option>)}</select></label>
      <dl className="booking-summary">
       <dt>Venue</dt><dd>{facility.venue_name}</dd>
       <dt>Facility</dt><dd>{facility.name}</dd>
       <dt>Date</dt><dd>{bookingDate(date+'T12:00:00+05:30')}</dd>
       <dt>Time</dt><dd>{clock(start)}–{clock(start+duration)} IST</dd>
       <dt>Total</dt><dd><strong>{inr(facility.hourly_rate*100*duration/60)}</strong></dd>
       <dt>Payment</dt><dd>Pay at venue</dd>
      </dl>
      <p>{policyText(facility.cancellation_minutes)}</p>
      <button className="btn btn-primary" disabled={!loaded||busy||Boolean(error)} onClick={()=>void confirm()}>{busy?'Confirming…':!user?'Sign in to book':!user.onboarded?'Complete profile to book':'Confirm booking'}</button>
     </>:start<0&&<p>Choose an available start time to see the total and cancellation policy.</p>}
     <ErrorBox message={failure}/>
    </aside>
   </div>
  </>:!error&&<Skeleton/>}
 </div>
}

export function MyBookings() {
 const {user}=useStore()
 const {data,error,reload}=useData<BookingRecord[]>(user?'/bookings/mine':null)
 const [params]=useSearchParams()
 const confirmed=data?.find(item=>item.id===params.get('confirmed')&&item.status!=='cancelled')
 const [tab,setTab]=useState<BookingRecord['status']>('upcoming')
 const [selection,setSelection]=useState<BookingRecord>()
 const [busy,setBusy]=useState(false)
 const {act}=useAction()
 const items=data?.filter(item=>item.status===tab).sort((a,b)=>tab==='upcoming'?a.starts_at.localeCompare(b.starts_at):b.starts_at.localeCompare(a.starts_at))
 async function cancel(id:string) {
  setBusy(true)
  try {
   if(await act('/bookings/reservations/'+id+'/cancel',{},'Booking cancelled'))setSelection(undefined)
   reload()
  } finally {setBusy(false)}
 }
 return <div className="wrap page stack">
  <Header title="My Bookings" action={<Link className="btn btn-outline" to="/booking">Browse facilities</Link>}/>
  {confirmed&&<p className="success" role="status">Booking confirmed at {confirmed.venue_name}.{confirmed.payment_status==='unpaid'?' Pay at the venue.':''}</p>}
  <div className="tabs" aria-label="Booking status">{Object.entries(bookingStatuses).map(([key,label])=><button type="button" className={tab===key?'active':''} aria-pressed={tab===key} key={key} onClick={()=>setTab(key as BookingRecord['status'])}>{label}</button>)}</div>
  <ErrorBox message={error} retry={reload}/>
  {items?items.length?<div className="booking-records">{items.map(item=><article className="surface stack" key={item.id}>
   <h2>{item.facility_name}</h2><p>{item.venue_name} · {item.locality}, {item.city_name}</p>
   <p>{bookingDate(item.starts_at)} · {bookingRange(item.starts_at,item.ends_at)}</p>
   <p className="booking-reference">Reference {item.id}</p>
   <div className="chips"><span className={'badge '+bookingStatusTone[item.status]}>{bookingStatuses[item.status]}</span><span className={'badge '+paymentStatusTone[item.payment_status]}>{paymentStatuses[item.payment_status]}</span><strong>{inr(item.total_paise)}</strong></div>
   {item.status==='upcoming'&&<p>{policyText(item.cancellation_minutes)}</p>}{item.cancellation_reason&&<p>{item.cancellation_reason}</p>}
   <div className="button-row"><Directions address={item.venue_name+', '+item.address} location={item}/>{item.can_cancel&&<button className="btn btn-outline" onClick={()=>setSelection(item)}>Cancel booking</button>}</div>
  </article>)}</div>:<Empty title={'No '+tab+' bookings'}/>:!error&&<Skeleton/>}
  {selection&&<Modal title="Cancel booking" onClose={()=>{if(!busy)setSelection(undefined)}}>
   <div className="stack"><p>Cancel {selection.facility_name} at {selection.venue_name} on {bookingDate(selection.starts_at)}?</p>
   <button className="btn btn-primary" disabled={busy} onClick={()=>void cancel(selection.id)}>Confirm cancellation</button></div>
  </Modal>}
 </div>
}
