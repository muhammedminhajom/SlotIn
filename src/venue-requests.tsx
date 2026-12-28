import { useEffect, useId, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, useData, useStore } from './state'
import { venueRate, dateText, type Venue } from './model'
import { GoogleMap } from './maps'
import { mapsUrl, coordinates } from './maps-sdk'
import { Empty, ErrorBox, Modal, Skeleton } from './ui'

export type MatchDraft = {
 title:string;sport_id:string;description:string;skill:string;beginner:boolean;newcomer:boolean;
 city_id:string;locality:string;venue_id:string;date:string;start:string;end:string;capacity:number;existing:number;
 host_playing:boolean;waitlist:boolean;paid:boolean;venue_cost:number;price:number;equipment:string;rules:string;cancellation:string
}
export type SavedVenueDraft = {
 id:string;data:MatchDraft;edit_match_id:string|null;updated_at:string;venue_name:string;
 venue_status:RequestStatus;venue_id:string|null;request_id:string|null
}
type RequestStatus='pending'|'approved'|'rejected'|'changes_requested'
const labels:Record<RequestStatus,string>={pending:'Pending',approved:'Approved',rejected:'Rejected',changes_requested:'Changes requested'}
type VenueFields={
 name:string;city_id:string;locality:string;address:string;description:string;google_place_id:string|null;
 latitude:number|null;longitude:number|null;rate:number|null;opening:string|null;closing:string|null;
 amenities:string;website:string|null;notes:string;sports:string[]
}
type VenueRequest=VenueFields&{
 id:string;status:RequestStatus;reason:string|null;approved_venue_id:string|null;city_name:string;
 submitted_by?:string;created_at:string;updated_at:string
}
export type VenueSubmission={created?:boolean;venue_id?:string;draft_id?:string;request_id?:string|null;status?:RequestStatus}

export function VenueRequestForm({values,onSave,submitLabel,skipPublicCheck=false}:{
 values:Partial<VenueFields>;onSave:(value:VenueFields&{public_venue:true})=>Promise<void>;submitLabel:string;skipPublicCheck?:boolean
}){
 const {catalog}=useStore()
 const [city,setCity]=useState(values.city_id??'')
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const cityInfo=catalog?.cities.find(item=>item.id===city)
 const localitiesId=useId()
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(busy)return
  const form=new FormData(event.currentTarget)
  const read=(name:string)=>String(form.get(name)??'').trim()
  const number=(name:string)=>read(name)===''?null:Number(read(name))
  const value={
   name:read('name'),city_id:city,locality:read('locality'),address:read('address'),description:read('description'),
   google_place_id:read('google_place_id')||null,latitude:number('latitude'),longitude:number('longitude'),rate:number('rate'),
   opening:read('opening')||null,closing:read('closing')||null,amenities:read('amenities'),website:read('website')||null,
   notes:read('notes'),sports:form.getAll('sports').map(String),public_venue:true as const
  }
  if(value.name.length<2||value.address.length<4||value.locality.length<2||value.description.length<10)
   return setError('Enter a venue name, locality, full public address and a description of at least 10 characters.')
  if(!value.sports.length)return setError('Choose at least one sport.')
  if((value.latitude===null)!==(value.longitude===null))return setError('Enter both coordinates or leave both blank.')
  if((value.opening===null)!==(value.closing===null)||value.opening&&value.closing&&value.opening>=value.closing)
   return setError('Enter both times, with closing after opening.')
  if(value.website){
   const url=new URL(value.website)
   if(!['https:','http:'].includes(url.protocol)||url.username||url.password||!url.hostname.includes('.')||url.search||url.hash)
    return setError('Enter the public venue website without login information or tracking parameters.')
  }
  const venueText=[value.name,value.locality,value.address,value.description,value.amenities,value.notes]
  if(venueText.some(field=>/[<>]|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|(?:\+?\d[ ().-]*){8,}/i.test(field)))
   return setError('Use plain venue information without private contact details.')
  setBusy(true);setError('')
  try{await onSave(value)}catch(error){setError((error as Error).message)}finally{setBusy(false)}
 }
 return <form className="form-stack" onSubmit={submit}>
  <p>Use the public venue’s own information. Share only a public sports facility’s address and coordinates.</p>
  <label>Venue name<input name="name" required minLength={2} maxLength={100} defaultValue={values.name}/></label>
  <div className="form-grid">
   <label>City<select required value={city} onChange={e=>setCity(e.target.value)}><option value="">Select city</option>{catalog?.cities.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
   <label>Locality<input key={city} name="locality" required minLength={2} maxLength={100} list={localitiesId} defaultValue={city===values.city_id?values.locality:''}/></label>
   <datalist id={localitiesId}>{cityInfo?.localities.map(item=><option key={item} value={item}/>)}</datalist>
  </div>
  <label>Full address<textarea name="address" rows={2} required minLength={4} maxLength={300} defaultValue={values.address}/></label>
  <fieldset><legend>Supported sports</legend><div className="form-grid">{catalog?.sports.map(sport=><label className="check" key={sport.id}>
   <input type="checkbox" name="sports" value={sport.id} defaultChecked={values.sports?.includes(sport.id)}/>{sport.name}
  </label>)}</div></fieldset>
  <label>Venue description<textarea name="description" required minLength={10} maxLength={1400} rows={3} defaultValue={values.description}/></label>
  <label>Available amenities<textarea name="amenities" rows={2} maxLength={600} defaultValue={values.amenities}/></label>
  <div className="form-grid">
   <label>Hourly rental rate (₹, optional)<input name="rate" type="number" min={0} max={100000} defaultValue={values.rate??''}/></label>
   <label>Venue website (optional)<input name="website" type="url" maxLength={500} defaultValue={values.website??''}/></label>
   <label>Opening time (optional)<input name="opening" type="time" defaultValue={values.opening??''}/></label>
   <label>Closing time (optional)<input name="closing" type="time" defaultValue={values.closing??''}/></label>
  </div>
  <details open={Boolean(values.google_place_id||values.latitude!=null)||undefined}><summary>Map information (optional)</summary><div className="form-stack spaced">
   <label>Google Place ID<input name="google_place_id" pattern="[A-Za-z0-9_\-]+" maxLength={512} defaultValue={values.google_place_id??''}/></label>
   <p>Enter coordinates from the venue’s own records when available.</p>
   <div className="form-grid">
    <label>Public venue latitude<input name="latitude" type="number" min={-90} max={90} step="any" defaultValue={values.latitude??''}/></label>
    <label>Public venue longitude<input name="longitude" type="number" min={-180} max={180} step="any" defaultValue={values.longitude??''}/></label>
   </div>
  </div></details>
  <label>Notes for the administrator<textarea name="notes" rows={2} maxLength={1000} defaultValue={values.notes}/></label>
  {!skipPublicCheck&&<label className="check"><input type="checkbox" required/>I confirm this is a public sports venue.</label>}
  <ErrorBox message={error}/><button className="btn btn-primary" disabled={busy}>{busy?'Saving…':submitLabel}</button>
 </form>
}

type GooglePlace={id:string;name:string;address:string;latitude?:number;longitude?:number;attributions:string[];venues:Venue[]}
export function GoogleVenueSearch({city,locality,sport,onSelect,onRequest}:{
 city:string;locality:string;sport:string;onSelect:(venue:Venue)=>void;onRequest:(placeId:string)=>void
}){
 const [query,setQuery]=useState('')
 const [attempt,setAttempt]=useState(0)
 const [selected,setSelected]=useState('')
 const params=new URLSearchParams({q:query.trim(),city_id:city,sport_id:sport,locality})
 const path=city&&sport&&query.trim().length>=3?'/venue-search?'+params:null
 const [result,setResult]=useState<{path:string;items?:GooglePlace[];error?:string}>()
 useEffect(()=>{
  if(!path)return
  let active=true
  const timer=window.setTimeout(()=>{
   void api<GooglePlace[]>(path).then(items=>{if(active)setResult({path,items})},
    error=>{if(active)setResult({path,error:error.message})})
  },500)
  return ()=>{active=false;window.clearTimeout(timer)}
 },[path,attempt])
 const current=result?.path===path?result:undefined
 const place=current?.items?.find(item=>item.id===selected)
 const point=coordinates(place)
 return <section className="surface stack">
  <label>Search Google Maps<input type="search" maxLength={100} value={query} placeholder="Turf, court, stadium or venue name" onChange={e=>{setQuery(e.target.value);setSelected('');setResult(undefined)}}/></label>
  {!city?<p>Select a city to search.</p>:path&&!current?<p role="status">Searching Google Maps…</p>:null}
  <ErrorBox message={current?.error} retry={()=>{setResult(undefined);setAttempt(value=>value+1)}}/>
  {current?.items?.length===0&&<p>No places found. Try the venue name or request it manually.</p>}
  {Boolean(current?.items?.length)&&<div className="surface stack venue-google-results">
   <strong translate="no">Google Maps</strong>
   {current?.items?.map(item=><button className="btn btn-outline venue-place-result" type="button" key={item.id} aria-pressed={item.id===selected} onClick={()=>setSelected(item.id)}>
    <strong>{item.name}</strong><span>{item.address}</span>{item.attributions.length>0&&<small>{item.attributions.join(' · ')}</small>}
   </button>)}
   {place&&<div className="stack">
    {point&&<GoogleMap pins={[{id:place.id,title:place.name,point}]} label={'Map for '+place.name}/>}
    <a className="text-link" href={mapsUrl({google_place_id:place.id},place.address||place.name)} target="_blank" rel="noopener noreferrer">View on Google Maps</a>
    {place.venues.length?place.venues.map(venue=>venue.city_id===city&&venue.sports.includes(sport)?
     <button key={venue.id} type="button" className="btn btn-primary" onClick={()=>onSelect(venue)}>Select {venue.name}</button>:
     <p key={venue.id}><Link to={'/venues/'+venue.id}>{venue.name}</Link> is listed for a different city or sport.</p>):
     <button type="button" className="btn btn-primary" onClick={()=>onRequest(place.id)}>Request this venue</button>}
   </div>}
  </div>}
 </section>
}

export function MyVenueRequests(){
 const {data,error,reload}=useData<{requests:VenueRequest[];drafts:SavedVenueDraft[]}>('/venue-requests')
 const [editing,setEditing]=useState<VenueRequest|null>(null)
 const {notify}=useStore()
 return <section className="stack spaced" aria-label="My Venue Requests">
  <h2>My Venue Requests</h2><ErrorBox message={error} retry={reload}/>
  {!data&&!error&&<Skeleton/>}
  {data&&!data.requests.length&&!data.drafts.length&&<Empty title="No venue requests or drafts yet" action={<Link className="btn btn-soft" to="/host-match">Host a match</Link>}/>}
  {data?.requests.map(request=><article className="surface stack venue-request-card" key={request.id}>
   <div className="results-bar"><h3>{request.name}</h3><span className="badge neutral">{labels[request.status]}</span></div>
   <p>{request.locality}, {request.city_name} · {dateText(request.created_at)}</p>
   {request.reason&&<p><strong>Administrator feedback</strong><br/>{request.reason}</p>}
   <div className="button-row">
    {request.approved_venue_id&&<Link className="btn btn-soft btn-small" to={'/venues/'+request.approved_venue_id}>Open approved venue</Link>}
    {request.status==='changes_requested'&&<button className="btn btn-primary btn-small" onClick={()=>setEditing(request)}>Edit and resubmit</button>}
   </div>
  </article>)}
  {Boolean(data?.drafts.length)&&<h2>Saved match drafts</h2>}
  {data?.drafts.map(draft=><article className="surface stack venue-request-card" key={draft.id}>
   <h3>{draft.data.title||'Untitled match'}</h3>
   <p>{draft.venue_name} · {labels[draft.venue_status]}</p>
   <Link className="btn btn-outline btn-small" to={'/host-match?draft='+draft.id}>Resume match draft</Link>
  </article>)}
  {editing&&<Modal title={'Edit '+editing.name} onClose={()=>setEditing(null)}><VenueRequestForm values={editing} submitLabel="Resubmit for review" onSave={async value=>{
   await api('/venue-requests/'+editing.id,'PUT',value);setEditing(null);reload();notify('Venue request resubmitted')
  }}/></Modal>}
 </section>
}

export function AdminVenueRequests({tab,query}:{tab:RequestStatus|'open';query:string}){
 const {data,error,reload}=useData<VenueRequest[]>('/admin/venue-requests')
 const {catalog,notify,refresh}=useStore()
 const [params,setParams]=useSearchParams()
 const selected=data?.find(request=>request.id===params.get('review'))
 const [editing,setEditing]=useState(false)
 const [reason,setReason]=useState('')
 const [busy,setBusy]=useState(false)
 const [feedback,setFeedback]=useState('')
 function open(id?:string){
  setEditing(false);setReason('');setFeedback('')
  const next=new URLSearchParams(params)
  if(id)next.set('review',id);else next.delete('review')
  setParams(next)
 }
 async function review(action:string){
  if(busy||!selected)return
  setBusy(true);setFeedback('')
  try{
   await api('/admin/venue-requests/'+selected.id,'PATCH',{action,version:selected.updated_at,...(action!=='approve'&&{reason})})
   open();reload();void refresh();notify('Venue review saved')
  }catch(error){setFeedback((error as Error).message)}finally{setBusy(false)}
 }
 const items=data?.filter(request=>(tab==='open'?['pending','changes_requested'].includes(request.status):request.status===tab)
  &&[request.name,request.locality,request.city_name,request.submitted_by].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
 return <section className="stack spaced">
  <ErrorBox message={error} retry={reload}/>
  {!items&&!error&&<Skeleton/>}
  {items?.length===0&&<Empty title="No venue requests in this view"/>}
  {items?.map(item=><article className="surface stack venue-request-card" key={item.id}>
   <div className="results-bar"><h3>{item.name}</h3><span className="badge neutral">{labels[item.status]}</span></div>
   <p>{item.locality}, {item.city_name} · {item.sports.map(id=>catalog?.sports.find(s=>s.id===id)?.name??id).join(', ')}</p>
   <p>{item.submitted_by??'Former player'} · {dateText(item.created_at)}</p>
   <button className="btn btn-soft btn-small" onClick={()=>open(item.id)}>View details</button>
  </article>)}
  {selected&&<Modal title={selected.name} onClose={()=>open()}>
   {editing?<VenueRequestForm values={selected} skipPublicCheck submitLabel="Save request details" onSave={async venue=>{
    await api('/admin/venue-requests/'+selected.id,'PATCH',{action:'edit',venue,version:selected.updated_at});setEditing(false);reload()
   }}/>:<div className="stack venue-request-card">
    <p><strong>{labels[selected.status]}</strong> · {selected.submitted_by??'Former player'} · {dateText(selected.created_at)}</p>
    <p>{selected.address} · {selected.locality}, {selected.city_name}</p>
    <p>{selected.sports.map(id=>catalog?.sports.find(s=>s.id===id)?.name??id).join(', ')}</p>
    <p>{selected.description}</p><p>{venueRate(selected)} · {selected.opening&&selected.closing?selected.opening+'–'+selected.closing+' IST':'Hours unconfirmed'}</p>
    {selected.amenities&&<p><strong>Amenities</strong><br/>{selected.amenities}</p>}
    {selected.notes&&<p><strong>Submission notes</strong><br/>{selected.notes}</p>}
    {selected.reason&&<p><strong>Administrator feedback</strong><br/>{selected.reason}</p>}
    {selected.website&&<a href={selected.website} target="_blank" rel="noopener noreferrer">Venue website</a>}
    <div className="button-row">
     <a className="btn btn-outline btn-small" href={mapsUrl(selected,selected.address)} target="_blank" rel="noopener noreferrer">View on Google Maps</a>
     {selected.approved_venue_id&&<Link className="btn btn-soft btn-small" to={'/venues/'+selected.approved_venue_id}>Open approved venue</Link>}
    </div>
    {['pending','changes_requested'].includes(selected.status)&&<>
     <button className="btn btn-outline" onClick={()=>setEditing(true)} disabled={busy}>Edit submitted information</button>
     <label>Feedback for rejection or requested changes<textarea maxLength={500} value={reason} onChange={event=>setReason(event.target.value)}/></label>
     <ErrorBox message={feedback} retry={feedback.includes('Reload')?reload:undefined}/>
     <div className="button-row">
      <button className="btn btn-primary" disabled={busy} onClick={()=>void review('approve')}>Approve</button>
      <button className="btn btn-outline" disabled={busy||reason.trim().length<2} onClick={()=>void review('request_changes')}>Request changes</button>
      <button className="btn btn-danger" disabled={busy||reason.trim().length<2} onClick={()=>void review('reject')}>Reject</button>
     </div>
    </>}
   </div>}
  </Modal>}
 </section>
}
