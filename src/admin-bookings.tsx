import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api, useData, useStore } from './state'
import { Empty, ErrorBox, Modal, Skeleton, readPicture } from './ui'
import { today } from './model'
import { availableDurations, bookingDate, bookingRange, bookingStatuses, bookingStatusTone, clock, durationText, facilityTypes, facilityTypeText, inr, maxBookingDate, paymentStatuses, paymentStatusTone, type BookingRecord, type Facility, type Hours, type SlotStatus } from './booking-model'

type VenueSetup={id:string;name:string;active:boolean;booking_enabled:boolean;contact_phone:string|null}
type FacilitySetup=Facility&{schedule:Hours[]}
type Dialog={title:string;body:ReactNode}
const base='/admin/bookings'
const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']
const read=(data:FormData,key:string)=>String(data.get(key)??'')
function timeOptions(from:number,to:number) {
 return Array.from({length:(to-from)/30+1},(_,offset)=>{
  const minute=from+offset*30
  return <option key={minute} value={minute}>{clock(minute)}</option>
 })
}

export function AdminBookings({query}:{query:string}) {
 const [tab,setTab]=useState<'records'|'venues'>('records')
 const [dialog,setDialog]=useState<Dialog>()
 const [configuration,setConfiguration]=useState('')
 const [filter,setFilter]=useState({venue:'',facility:'',date:'',status:''})
 const [page,setPage]=useState<{key:string;number:number}>()
 const {data:setup,error:setupError,reload:reloadSetup}=useData<{venues:VenueSetup[];facilities:FacilitySetup[]}>(base+'/setup')
 const search=new URLSearchParams(Object.entries({...filter,q:query.trim().slice(0,200)}).filter(([,value])=>value))
 const filterKey=search.toString()
 const pageNumber=page?.key===filterKey?page.number:1
 search.set('page',String(pageNumber))
 const {data:records,error:recordsError,reload:reloadRecords}=useData<{bookings:BookingRecord[];more:boolean}>(tab==='records'?base+'?'+search:null)
 const venue=setup?.venues.find(item=>item.id===configuration)
 const close=()=>setDialog(undefined)
 function update() {
  reloadSetup()
  reloadRecords()
  close()
 }
 function open(title:string,body:ReactNode) {setDialog({title,body})}
 return <div className="stack">
  <div className="tabs booking-tabs">
   <button className={tab==='records'?'active':''} aria-pressed={tab==='records'} onClick={()=>setTab('records')}>Reservations</button>
   <button className={tab==='venues'?'active':''} aria-pressed={tab==='venues'} onClick={()=>setTab('venues')}>Venue setup</button>
  </div>
  <ErrorBox message={setupError} retry={reloadSetup}/>
  {tab==='records'?<>
   <div className="surface booking-filters">
    <label>Venue<select value={filter.venue} onChange={event=>setFilter({...filter,venue:event.target.value,facility:''})}><option value="">All venues</option>{setup?.venues.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <label>Facility<select value={filter.facility} onChange={event=>setFilter({...filter,facility:event.target.value})}><option value="">All facilities</option>{setup?.facilities.filter(item=>!filter.venue||item.venue_id===filter.venue).map(item=><option key={item.id} value={item.id}>{item.venue_name} · {item.name}</option>)}</select></label>
    <label>Date (IST)<input type="date" value={filter.date} onChange={event=>setFilter({...filter,date:event.target.value})}/></label>
    <label>Status<select value={filter.status} onChange={event=>setFilter({...filter,status:event.target.value})}><option value="">All statuses</option>{Object.entries(bookingStatuses).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
   </div>
   <div className="button-row"><button className="btn btn-primary" disabled={!setup?.facilities.length}
    onClick={()=>open('Record offline reservation',<OfflineForm facilities={setup!.facilities} initial={filter.facility} onSaved={update}/>)}>Record offline reservation</button></div>
   <ErrorBox message={recordsError} retry={reloadRecords}/>
   {records?records.bookings.length?<div className="admin-table"><table><thead><tr>{['Reservation','Player','Date and time (IST)','Status','Payment','Actions'].map(heading=><th key={heading} scope="col">{heading}</th>)}</tr></thead>
    <tbody>{records.bookings.map(item=><tr key={item.id}>
     <td><strong>{item.facility_name}</strong><small>{item.venue_name}</small><small className="booking-reference">{item.id}</small><small>{item.source==='offline'?'Offline':'SlotIn'}</small></td>
     <td>{item.player_name||'Former player'}<small>{item.player_email}</small></td>
     <td>{bookingDate(item.starts_at)}<small>{bookingRange(item.starts_at,item.ends_at)}</small></td>
     <td><span className={'badge '+bookingStatusTone[item.status]}>{bookingStatuses[item.status]}</span><small>{item.cancellation_reason}</small></td>
     <td>{inr(item.total_paise)}<small><span className={'badge '+paymentStatusTone[item.payment_status]}>{paymentStatuses[item.payment_status]}</span></small></td>
     <td><div className="stack">
      {item.status==='upcoming'&&<button className="text-link" onClick={()=>open('Cancel booking',<BookingForm label="Cancel booking" onSaved={update}
       save={data=>api(base+'/reservations/'+item.id+'/cancel','POST',{reason:read(data,'reason')})}>
       <p>{item.facility_name} · {bookingDate(item.starts_at)} · {bookingRange(item.starts_at,item.ends_at)}</p>
       <label>Reason for the player<textarea name="reason" required maxLength={300}/></label>
      </BookingForm>)}>Cancel booking</button>}
      {item.payment_status!=='not_required'&&<button className="text-link" onClick={()=>open('Update payment status',<BookingForm label="Save payment status" onSaved={update}
       save={data=>api(base+'/reservations/'+item.id+'/payment','PUT',{status:read(data,'status')})}>
       <label>Venue payment<select name="status" defaultValue={item.payment_status}><option value="paid">Paid at venue</option><option value="unpaid">Unpaid</option></select></label>
      </BookingForm>)}>Update payment</button>}
     </div></td>
    </tr>)}</tbody>
   </table></div>:<Empty title="No matching reservations"/>:!recordsError&&<Skeleton/>}
   {(pageNumber>1||records?.more)&&<div className="button-row">
    <button className="btn btn-outline" disabled={pageNumber===1} onClick={()=>setPage({key:filterKey,number:pageNumber-1})}>Previous page</button>
    <span>Page {pageNumber}</span><button className="btn btn-outline" disabled={!records?.more} onClick={()=>setPage({key:filterKey,number:pageNumber+1})}>Next page</button>
   </div>}
  </>:setup?<section className="surface stack">
   <label>Manage venue<select value={configuration} onChange={event=>setConfiguration(event.target.value)}><option value="">Select a venue</option>{setup.venues.map(item=><option value={item.id} key={item.id}>{item.name}{!item.active?' (inactive)':''}</option>)}</select></label>
   {venue&&<>
    <BookingForm key={venue.id} label="Save venue booking settings" onSaved={update}
     save={data=>api(base+'/venues/'+venue.id,'PUT',{enabled:data.has('enabled'),phone:read(data,'phone')})}>
     <label className="check"><input name="enabled" type="checkbox" defaultChecked={venue.booking_enabled}/> Accept SlotIn bookings</label>
     <label>Public venue phone<input name="phone" type="tel" maxLength={20} defaultValue={venue.contact_phone??''}/></label>
    </BookingForm>
    <div className="section-head"><h2>Facilities</h2><button className="btn btn-primary" onClick={()=>open('Add facility',<FacilityForm venue={venue.id} onSaved={update}/>)}>Add facility</button></div>
    <div className="booking-records">{setup.facilities.filter(item=>item.venue_id===venue.id).map(item=><article key={item.id} className="surface stack">
     <h3>{item.name}</h3><p>{facilityTypeText(item.facility_type)} · {inr(item.hourly_rate*100)} / hour</p>
     <p>{item.active?'Active':'Inactive'} · {item.schedule.length} open days each week</p>
     <div className="button-row">
      <button className="btn btn-outline btn-small" onClick={()=>open('Edit '+item.name,<FacilityForm venue={venue.id} facility={item} onSaved={update}/>)}>Edit facility</button>
      <button className="btn btn-outline btn-small" onClick={()=>open('Blocked times for '+item.name,<Blocks facility={item}/>)}>Blocked times</button>
      {venue.booking_enabled&&venue.active&&item.active&&<Link className="text-link" to={'/booking/'+item.id}>View public times</Link>}
     </div>
    </article>)}</div>
   </>}
  </section>:!setupError&&<Skeleton/>}
  {dialog&&<Modal title={dialog.title} onClose={close}>{dialog.body}</Modal>}
 </div>
}

function BookingForm({children,label,save,onSaved,disabled=false}:{children:ReactNode;label:string;save:(data:FormData)=>Promise<unknown>;onSaved:()=>void;disabled?:boolean}) {
 const {notify}=useStore()
 const [error,setError]=useState('')
 const [busy,setBusy]=useState(false)
 const pending=useRef(false)
 async function submit(event:FormEvent<HTMLFormElement>) {
  event.preventDefault()
  if(pending.current||disabled)return
  const values=new FormData(event.currentTarget)
  setError('')
  pending.current=true
  setBusy(true)
  try{await save(values);notify('Changes saved');onSaved()}
  catch(cause){setError((cause as Error).message)}
  finally{pending.current=false;setBusy(false)}
 }
 return <form className="form-stack" onSubmit={submit}>{children}<ErrorBox message={error}/><button className="btn btn-primary" disabled={busy||disabled}>{busy?'Saving…':label}</button></form>
}

function FacilityForm({venue,facility,onSaved}:{venue:string;facility?:FacilitySetup;onSaved:()=>void}) {
 const {catalog}=useStore()
 const [id]=useState(()=>facility?.id??crypto.randomUUID())
 const [hours,setHours]=useState(facility?.schedule.map(item=>item.weekday)??[])
 const sportOptions=[...new Set([...(catalog?.sports.map(item=>item.id)??[]),...(facility?.sports??[])])]
 return <BookingForm label="Save facility" onSaved={onSaved} save={async data=>{
  const file=data.get('upload')
  const photo=file instanceof File&&file.size?await readPicture(file):read(data,'photo').trim()||null
  const schedule=hours.map(weekday=>({weekday,opens_minute:Number(read(data,'opens'+weekday)),closes_minute:Number(read(data,'closes'+weekday))}))
  return api(base+'/venues/'+venue+'/facilities/'+id,'PUT',{name:read(data,'name'),facility_type:read(data,'type'),photo,
   hourly_rate:Number(read(data,'hourly_rate')),cancellation_minutes:Number(read(data,'cutoff')),
   active:data.has('active'),sports:data.getAll('sports'),schedule})
 }}>
  <div className="form-grid">
   <label>Facility name<input name="name" required maxLength={100} defaultValue={facility?.name}/></label>
   <label>Facility type<input name="type" list="booking-types" required maxLength={60} defaultValue={facility?.facility_type}/></label>
   <datalist id="booking-types">{facilityTypes.map(type=><option key={type} value={type}/>)}</datalist>
   <label>Hourly rate (INR)<input type="number" name="hourly_rate" required min="0" max="1000000" defaultValue={facility?.hourly_rate}/></label>
   <label>Cancellation cutoff (minutes)<input type="number" name="cutoff" required min="0" max="10080" defaultValue={facility?.cancellation_minutes??120}/></label>
   <label>Photo URL<input name="photo" maxLength={1000} defaultValue={facility?.photo??''}/></label>
   <label>Upload photo<input type="file" name="upload" accept="image/png,image/jpeg,image/webp"/></label>
  </div>
  <fieldset><legend>Supported sports</legend><div className="chips">{sportOptions.map(id=><label className="check" key={id}>
   <input type="checkbox" name="sports" value={id} defaultChecked={facility?.sports.includes(id)}/>{catalog?.sports.find(item=>item.id===id)?.name??id}
  </label>)}</div></fieldset>
  <label className="check"><input name="active" type="checkbox" defaultChecked={facility?.active??true}/> Accept reservations for this facility</label>
  <h3>Weekly opening hours (IST)</h3>
  <div className="booking-schedule">{weekdays.map((name,index)=>{
   const day=facility?.schedule.find(item=>item.weekday===index)
   return <fieldset className="stack" key={name}><legend>{name}</legend>
    <label className="check"><input type="checkbox" checked={hours.includes(index)} onChange={event=>setHours(event.target.checked?[...hours,index]:hours.filter(value=>value!==index))}/> Open</label>
    <label>Opens<select name={'opens'+index} disabled={!hours.includes(index)} defaultValue={day?.opens_minute??360}>{timeOptions(0,1410)}</select></label>
    <label>Closes<select name={'closes'+index} disabled={!hours.includes(index)} defaultValue={day?.closes_minute??1320}>{timeOptions(30,1440)}</select></label>
   </fieldset>
  })}</div>
 </BookingForm>
}

function Blocks({facility}:{facility:FacilitySetup}) {
 const path=base+'/facilities/'+facility.id+'/blocks'
 const {data,error,reload}=useData<{id:string;starts_at:string;ends_at:string;reason:string}[]>(path)
 const {notify}=useStore()
 const [pending,setPending]=useState('')
 const [failure,setFailure]=useState('')
 const [start,setStart]=useState(360)
 async function remove(id:string) {
  if(pending)return
  setPending(id);setFailure('')
  try{await api(path+'/'+id,'DELETE');notify('Blocked time removed');reload()}
  catch(cause){setFailure((cause as Error).message)}
  finally{setPending('')}
 }
 return <div className="stack">
  <ErrorBox message={error??failure} retry={error?reload:undefined}/>
  {data?.length?data.map(item=><div className="surface stack" key={item.id}>
   <strong>{bookingDate(item.starts_at)} · {bookingRange(item.starts_at,item.ends_at)}</strong><p>{item.reason}</p>
   <button type="button" className="text-link" disabled={Boolean(pending)} onClick={()=>void remove(item.id)}>Remove block</button>
  </div>):data?<p>No future blocks.</p>:!error&&<Skeleton/>}
  <BookingForm label="Block time" onSaved={reload} save={data=>api(path,'POST',{date:read(data,'date'),start,duration:Number(read(data,'end'))-start,reason:read(data,'reason')})}>
   <div className="form-grid">
    <label>Date (IST)<input name="date" type="date" required min={today()} defaultValue={today()}/></label>
    <label>Starts (IST)<select value={start} onChange={event=>setStart(Number(event.target.value))}>{timeOptions(0,1410)}</select></label>
    <label>Ends (IST)<select key={start} name="end" defaultValue={start+30}>{timeOptions(start+30,1440)}</select></label>
   </div>
   <label>Reason<textarea name="reason" required maxLength={300}/></label>
  </BookingForm>
 </div>
}

function OfflineForm({facilities,initial,onSaved}:{facilities:FacilitySetup[];initial:string;onSaved:()=>void}) {
 const [id,setId]=useState(initial)
 const [date,setDate]=useState(today())
 const [start,setStart]=useState(-1)
 const [duration,setDuration]=useState(30)
 const {data,error,reload}=useData<{facility:Facility&{availability:SlotStatus[]}}>(id&&date?'/bookings/facilities/'+id+'?date='+date:null)
 const lengths=data&&start>=0?availableDurations(data.facility.availability,start):[]
 const valid=lengths.includes(duration)
 const request=useRef<{key:string;id:string}|null>(null)
 return <BookingForm label="Save offline reservation" disabled={!data||!valid||Boolean(error)} onSaved={onSaved} save={async values=>{
  if(!data||!valid)return
  const payload={facility:id,date,start,duration,total_paise:data.facility.hourly_rate*100*duration/60,
   cancellation_minutes:data.facility.cancellation_minutes,player_email:read(values,'email')||undefined,offline_name:read(values,'name')||undefined}
  const key=JSON.stringify(payload)
  if(request.current?.key!==key)request.current={key,id:crypto.randomUUID()}
  try{await api(base+'/reservations','POST',{id:request.current.id,...payload})}
  catch(cause){reload();throw cause}
 }}>
  <label>Facility<select aria-label="Facility" value={id} onChange={event=>{setId(event.target.value);setStart(-1);setDuration(30)}}><option value="">Select a facility</option>{facilities.filter(item=>item.active).map(item=><option key={item.id} value={item.id}>{item.venue_name} · {item.name}</option>)}</select></label>
  <label>Date (IST)<input type="date" required min={today()} max={maxBookingDate()} value={date} onChange={event=>{setDate(event.target.value);setStart(-1);setDuration(30)}}/></label>
  <ErrorBox message={error} retry={reload}/>
  {data&&<>
   <label>Available start time (IST)<select aria-label="Available start time (IST)" value={start} onChange={event=>{setStart(Number(event.target.value));setDuration(30)}}>
    <option value={-1}>Choose a time</option>{data.facility.availability.map((status,index)=>status==='available'?<option key={index} value={index*30}>{clock(index*30)}</option>:null)}
   </select></label>
   {lengths.length>0&&<label>Duration<select value={duration} onChange={event=>setDuration(Number(event.target.value))}>{lengths.map(value=><option key={value} value={value}>{durationText(value)}</option>)}</select></label>}
   {valid&&<p>Total {inr(data.facility.hourly_rate*100*duration/60)} · Pay at venue</p>}
  </>}
  <p>Enter a SlotIn player email or a guest name.</p>
  <label>SlotIn player email<input name="email" type="email" maxLength={254}/></label>
  <label>Guest name<input name="name" maxLength={100}/></label>
 </BookingForm>
}
