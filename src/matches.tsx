import { VenueLocation, VenueMap } from './maps'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, BellOff, CalendarDays, Clock3, Flag, MapPin, MessageCircle, Plus, Send, Share2, ShieldCheck, Users } from 'lucide-react'
import { api, useData, useStore } from './state'
import { belongs, dateText, dayKey, discoveryDay, downloadCalendar, isUpcoming, money, slots, timeKey, timeRange, timeText, today, venueRate, type Match, type Player, type Venue } from './model'
import { Avatar, Directions, Empty, ErrorBox, Header, Modal, SaveButton, Skeleton, SlotBar, Status, Stepper, useAction } from './ui'
import { GoogleVenueSearch, MyVenueRequests, VenueRequestForm, type MatchDraft, type SavedVenueDraft, type VenueSubmission } from './venue-requests'
import { cityCenters } from './maps-sdk'

export function MatchDetails() {
 const {id}=useParams()
 const store=useStore()
 const {data:match,error,reload}=useData<Match>('/matches/'+id)
 const {act,signedIn}=useAction()
 const [confirm,setConfirm]=useState<string|null>(null)
 const [viewPlayer,setViewPlayer]=useState<Player|null>(null)
 const [busy,setBusy]=useState(false)
 const [conflicts,setConflicts]=useState<{title:string;starts_at:string}[]>([])
 const [checkError,setCheckError]=useState('')
 const {user,personal,notify}=store
 if(!match)return <div className="wrap page"><ErrorBox message={error} retry={reload}/>{!error&&<Skeleton/>}<Link className="text-link" to="/explore">Browse matches</Link></div>
 const owner=Boolean(user&&match.host_id===user.id)
 const joined=belongs(personal?.joined,match.id)
 const waiting=belongs(personal?.waiting,match.id)
 const eligible=isUpcoming(match)
 const action=owner?null:joined&&eligible?'leave':waiting&&eligible&&slots(match)===0?'unwait':eligible&&slots(match)>0?'join':eligible&&match.waitlist?'wait':null
 const titles:Record<string,string>={join:'Join match',leave:'Leave match',wait:'Join waiting list',unwait:'Leave waiting list'}
 async function openConfirmation(next:string) {
  if (!signedIn()||!match||busy)return
  setCheckError('')
  setConflicts([])
  if (next==='join') {
   setBusy(true)
   try {
    const preview=await api<{conflicts:{title:string;starts_at:string}[]}>('/matches/'+match.id+'/join-check')
    setConflicts(preview.conflicts)
   } catch (error) {setCheckError((error as Error).message);return}
   finally {setBusy(false)}
  }
  setConfirm(next)
 }
 async function change(){
  if(!confirm||!match||busy)return
  setBusy(true)
  if(await act('/matches/'+match.id+'/participation',{action:confirm,allow_conflict:conflicts.length>0},({join:'You joined the match',leave:'You left the match',wait:'Added to the waiting list',unwait:'Removed from the waiting list'})[confirm]??'Match updated')){setConfirm(null);reload()}
  else if(confirm==='join'){
   const preview=await api<{conflicts:{title:string;starts_at:string}[]}>('/matches/'+match.id+'/join-check').catch(()=>null)
   if(preview)setConflicts(preview.conflicts)
  }
  setBusy(false)
 }
 async function share(){
  try{
   if(navigator.share)await navigator.share({title:match!.title,url:location.href})
   else{await navigator.clipboard.writeText(location.href);notify('Match link copied')}
  }catch(error){if((error as Error).name!=='AbortError')notify('Copy the match URL from your address bar.')}
 }
 return <div className="wrap page"><Link className="text-link back-link" to="/explore"><ArrowLeft size={17}/> Explore matches</Link>
  <div className="detail-feature"><img src={match.image} alt=""/><div><span className="tag">{match.sport_name}</span><h1>{match.title}</h1><p><MapPin size={16}/> {match.venue_name} · {match.locality}, {match.city_name}</p></div><SaveButton id={match.id}/></div>
  <div className="detail-grid"><div className="stack">
   <section className="surface stack"><h2>About the match</h2><p>{match.description}</p><div className="detail-facts"><span><CalendarDays size={19}/>{dateText(match.starts_at)}</span><span><Clock3 size={19}/>{timeRange(match)} · {Math.round((+new Date(match.ends_at)-+new Date(match.starts_at))/60000)} min</span><span><Users size={19}/>{match.skill}</span><span><ShieldCheck size={19}/>Hosted by {match.host_name}</span></div>{(match.beginner||match.newcomer)&&<div className="chips">{match.beginner&&<span className="tag">Beginner friendly</span>}{match.newcomer&&<span className="tag">Newcomer friendly</span>}</div>}</section>
   <section className="surface stack"><h2>Venue</h2><h3><Link to={'/venues/'+match.venue_id}>{match.venue_name}</Link></h3><p>{match.address}</p><VenueLocation title={match.venue_name} address={match.address} venue={match}/></section>
   <section className="surface stack"><h2>Rules and equipment</h2><p>{match.rules||'Follow the venue and host’s rules.'}</p><h3>What to bring</h3><p>{match.equipment||'Check with the host what equipment is needed.'}</p><h3>Cancellation policy</h3><p>{match.cancellation||'Leave through My Matches if you can’t attend.'}</p></section>
  </div><aside className="stack detail-aside">
   <section className="surface stack"><Status match={match}/><h2>{money(match.price)} {match.price>0&&<small>per player</small>}</h2><SlotBar item={match}/>{match.rejection&&<ErrorBox message={match.rejection}/>}
    {match.participants?.length?<div className="avatar-row" aria-label="Visible participants">{match.participants.slice(0,10).map((p,i)=>
     p.profile_visible&&p.id!==user?.id&&['approved','completed'].includes(match.status)?
      <button className="icon-button" key={p.id} type="button" aria-label={'View player profile for '+p.name} onClick={()=>setViewPlayer(p)}><Avatar name={p.name} src={p.avatar}/></button>:
      <Avatar key={p.id??i} name={p.name} src={p.avatar}/>)}</div>:null}
    {joined&&<p className="success">You’re confirmed for this match.</p>}{waiting&&<p className="success">You’re on the waiting list.</p>}
    <ErrorBox message={checkError}/>{action&&<div className="sticky-action"><button disabled={busy} className={'btn '+(action==='leave'?'btn-outline':'btn-primary')} onClick={()=>void openConfirmation(action)}>{titles[action]}</button></div>}
    {waiting&&eligible&&action==='join'&&<button className="btn btn-outline" onClick={()=>setConfirm('unwait')}>Leave waiting list</button>}
    {owner&&<Link className="btn btn-primary" to={'/matches/'+match.id+'/manage'}>Manage match</Link>}
    {(joined||owner)&&['approved','completed'].includes(match.status)&&<Link className="btn btn-soft" to={'/matches/'+match.id+'/chat'}><MessageCircle size={17}/> Match chat</Link>}
    {joined&&<button type="button" className="btn btn-outline" onClick={()=>downloadCalendar(match)}><CalendarDays size={17}/> Add to calendar</button>}
    <button className="btn btn-outline" onClick={()=>void share()}><Share2 size={17}/> Share match</button>
    <Link className="text-link" to={'/my-reports?target='+encodeURIComponent('/matches/'+match.id)}><Flag size={15}/> Report match</Link>
   </section><section className="surface safety-note"><ShieldCheck size={21}/><p>Meet at the listed venue and keep private contact details out of match chat.</p></section>
  </aside></div>
  {confirm&&<Modal title={confirm==='join'?'Join '+match.title+'?':titles[confirm]+'?'} onClose={()=>setConfirm(null)}><p>{match.venue_name} · {dateText(match.starts_at)} · {timeRange(match)}</p>{confirm==='join'&&<p>{money(match.price)}{match.price>0?' per player':''}. Your confirmed place will appear in My Matches.</p>}{confirm==='join'&&conflicts.length>0&&<div className="error spaced"><strong>Schedule overlap</strong><p>This match overlaps with {conflicts.map(item=>item.title).join(', ')}. You can confirm if you still want to join.</p></div>}<div className="button-row spaced"><button className="btn btn-outline" onClick={()=>setConfirm(null)}>Cancel</button><button className="btn btn-primary" disabled={busy} onClick={()=>void change()}>{confirm==='join'?'Confirm join':titles[confirm]}</button></div></Modal>}
  {viewPlayer&&<SharedPlayer matchId={match.id} player={viewPlayer} close={()=>setViewPlayer(null)}/>}
 </div>
}

type SharedProfile={name:string;avatar:string|null;city?:string;sports?:{name:string;level:string|null}[];
 history?:{name:string;total:number}[];hosted?:{name:string;total:number}[];statistics?:{appearances:number;attended:number};online?:boolean}
function SharedPlayer({matchId,player,close}:{matchId:string;player:Player;close:()=>void}){
 const {data,error,reload}=useData<SharedProfile>('/matches/'+matchId+'/players/'+player.id)
 return <Modal title="Player profile" onClose={close}><div className="stack">
  <ErrorBox message={error} retry={reload}/>
  {!data&&!error&&<div className="skeleton" role="status" aria-label="Loading player profile"/>}
  {data&&<>
   <div className="button-row"><Avatar name={data.name} src={data.avatar}/><strong>{data.name}</strong>{data.online!==undefined&&<span className="tag">{data.online?'Active recently':'Offline'}</span>}</div>
   {data.city&&<p><MapPin size={16}/> {data.city}</p>}
   {data.sports&&<div><h3>Favourite sports</h3><p>{data.sports.map(sport=>[sport.name,sport.level].filter(Boolean).join(' · ')).join(', ')||'No sports listed'}</p></div>}
   {data.history&&<div><h3>Completed matches</h3><p>{data.history.map(item=>item.name+' '+item.total).join(', ')||'No completed matches'}</p></div>}
   {data.hosted&&<div><h3>Hosted matches</h3><p>{data.hosted.map(item=>item.name+' '+item.total).join(', ')||'No completed hosted matches'}</p></div>}
   {data.statistics&&<p>{data.statistics.attended} attended out of {data.statistics.appearances} recorded matches</p>}
  </>}
 </div></Modal>
}

const steps=['Match information','Location','Date and time','Player requirements','Pricing and rules','Review and submit']
function HostForm({match,initialVenue,saved}:{match?:Match;initialVenue?:string;saved?:SavedVenueDraft}) {
 const {catalog,user,notify,refresh}=useStore()
 const venue=catalog?.venues.find(v=>v.id===initialVenue)
 const firstSport=catalog?.sports.find(s=>s.id===venue?.sports[0])
 const [step,setStep]=useState(saved?2:1)
 const [showVenueMap,setShowVenueMap]=useState(false)
 const [showGoogle,setShowGoogle]=useState(false)
 const [venueQuery,setVenueQuery]=useState('')
 const [request,setRequest]=useState<{placeId:string|null}|null>(null)
 const requestDraftId=useRef(saved?.id)
 const [foundVenue,setFoundVenue]=useState<Venue|null>(null)
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const blank:MatchDraft={
  title:'',sport_id:firstSport?.id??'',description:'',skill:firstSport?.levels[0]??'',beginner:false,newcomer:false,city_id:venue?.city_id??user?.city_id??'',locality:venue?.locality??'',venue_id:venue?.id??'',date:'',start:'',end:'',capacity:firstSport?.default_slots??10,existing:0,host_playing:true,waitlist:true,paid:false,venue_cost:venue?.rate??0,price:0,equipment:'',rules:'',cancellation:''
 }
 const [draft,setDraft]=useState<MatchDraft>(()=>{
  if(saved){
   const approved=catalog?.venues.find(item=>item.id===saved.venue_id&&item.sports.includes(saved.data.sport_id))
   return {...saved.data,venue_id:approved?.id??'',city_id:approved?.city_id??saved.data.city_id,locality:approved?.locality??saved.data.locality}
  }
  if(!match)return blank
  const fields={...match,date:dayKey(match.starts_at),start:timeKey(match.starts_at),end:timeKey(match.ends_at),existing:match.existing??0,host_playing:match.host_playing??false,paid:match.price>0,venue_cost:match.venue_cost??0}
  return Object.fromEntries(Object.keys(blank).map(key=>[key,fields[key as keyof MatchDraft]??blank[key as keyof MatchDraft]])) as MatchDraft
 })
 const navigate=useNavigate()
 const sport=catalog?.sports.find(item=>item.id===draft.sport_id)
 const listed=catalog?.venues??[]
 const place=listed.find(item=>item.id===draft.venue_id)??(foundVenue?.id===draft.venue_id?foundVenue:undefined)
 const eligible=(v:Venue)=>v.city_id===draft.city_id&&v.sports.includes(draft.sport_id)&&(!draft.locality||v.locality===draft.locality)
 const options=(foundVenue&&!listed.some(v=>v.id===foundVenue.id)?[...listed,foundVenue]:listed).filter(eligible)
 const filtered=options.filter(v=>[v.name,v.address,v.locality].join(' ').toLowerCase().includes(venueQuery.trim().toLowerCase()))
 const localities=[...new Set([...(catalog?.cities.find(city=>city.id===draft.city_id)?.localities??[]),...listed.filter(v=>v.city_id===draft.city_id).map(v=>v.locality)])]
 const minutes=(value:string)=>+value.slice(0,2)*60+ +value.slice(3)
 const duration=draft.start&&draft.end?minutes(draft.end)-minutes(draft.start):0
 const suggested=Math.ceil(draft.venue_cost/Math.max(1,draft.capacity))
 function set<K extends keyof MatchDraft>(name:K,value:MatchDraft[K]){setDraft(previous=>({...previous,[name]:value}))}
 function selectVenue(venue:Venue){
  setFoundVenue(venue);setVenueQuery('');setError('')
  setDraft(previous=>({...previous,venue_id:venue.id,city_id:venue.city_id,locality:venue.locality,venue_cost:venue.rate??0}))
 }
 function openRequest(placeId:string|null){
  setError('')
  if(!draft.city_id){setError('Choose the city for your match first.');return}
  requestDraftId.current??=crypto.randomUUID()
  setRequest({placeId})
 }
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy)return;setError('')
  const starts=new Date(draft.date+'T'+draft.start+':00+05:30')
  const ends=new Date(draft.date+'T'+draft.end+':00+05:30')
  if(step===2&&(!place||!eligible(place))){setError('Choose a listed venue or request your venue and save the match as a draft.');return}
  if(step===3&&(+starts<=Date.now()||duration<=0)){setError('Choose a future time and an end time after the start.');return}
  if(step===4&&draft.existing+Number(draft.host_playing)>draft.capacity){setError('Confirmed players cannot exceed the maximum.');return}
  if(step<6){
   if(step===3&&place?.rate!=null&&duration>0&&!match) set('venue_cost',Math.ceil(place.rate*duration/60))
   setStep(step+1);return
  }
  setBusy(true)
  try {
   const {id}=await api<{id:string}>(match?'/matches/'+match.id:'/matches',match?'PUT':'POST',{...draft,draft_id:saved?.id,starts_at:starts.toISOString(),ends_at:ends.toISOString(),price:draft.paid?draft.price:0})
   await refresh();notify(match?'Match changes saved':'Your match has been submitted successfully and is waiting for admin approval.');navigate('/matches/'+id+'/manage')
  }catch(error){setError((error as Error).message)}finally{setBusy(false)}
 }
 const field=(name:'title'|'description'|'equipment'|'rules'|'cancellation',label:string,min=0,max=500,multi=false)=><label>{label}{multi?<textarea value={draft[name]} onChange={e=>set(name,e.target.value)} required={Boolean(min)} minLength={min} maxLength={max} rows={3}/>:<input value={draft[name]} onChange={e=>set(name,e.target.value)} required={Boolean(min)} minLength={min} maxLength={max}/>}</label>
 const check=(name:'beginner'|'newcomer'|'waitlist'|'paid'|'host_playing',label:string)=><label className="check"><input type="checkbox" checked={draft[name]} onChange={e=>set(name,e.target.checked)}/>{label}</label>
 return <div className="wrap page narrow"><Header title={match?'Edit Match':'Host a Match'} description={steps[step-1]+' · Step '+step+' of 6'}/>
  <form className="surface form-stack" onSubmit={submit}><Stepper current={step} total={6}/>
   {step===1&&<>{field('title','Match title',4,100)}<label>Sport<select aria-label="Sport" required value={draft.sport_id} onChange={e=>{
    const s=catalog?.sports.find(item=>item.id===e.target.value)
    setDraft({...draft,sport_id:e.target.value,skill:s?.levels[0]??'',capacity:s?.default_slots??10,venue_id:place?.sports.includes(e.target.value)?draft.venue_id:''})
   }}><option value="">Select sport</option>{catalog?.sports.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
   {field('description','Description',10,1600,true)}<label>Skill level<select required value={draft.skill} onChange={e=>set('skill',e.target.value)}><option value="">Select level</option>{sport?.levels.map(item=><option key={item}>{item}</option>)}</select></label>{check('beginner','Beginner friendly')}{check('newcomer','Newcomer friendly')}</>}
   {step===2&&<><label>City<select aria-label="City" required value={draft.city_id} onChange={e=>setDraft({...draft,city_id:e.target.value,locality:'',venue_id:''})}><option value="">Select city</option>{catalog?.cities.map(city=><option key={city.id} value={city.id}>{city.name}</option>)}</select></label>
   <label>Locality<select aria-label="Locality" value={draft.locality} onChange={e=>setDraft({...draft,locality:e.target.value,venue_id:''})}><option value="">Any locality</option>{localities.map(item=><option key={item}>{item}</option>)}</select></label>
   {saved&&!place&&<p role="status">{saved.venue_name} is {saved.venue_status.replaceAll('_',' ')}. You can choose another listed venue or return to My Venue Requests.</p>}
   {options.length>0?<><label>Search by venue name or address<input type="search" value={venueQuery} onChange={e=>setVenueQuery(e.target.value)}/></label>
    {filtered.length>0?<label>Listed venue<select aria-label="Listed venue" value={filtered.some(item=>item.id===draft.venue_id)?draft.venue_id:''} onChange={e=>{
     const venue=options.find(v=>v.id===e.target.value)
     if(venue)selectVenue(venue);else set('venue_id','')
    }}><option value="">Select venue</option>{filtered.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>:<p>No listed venues match your search.</p>}
    <button type="button" className="btn btn-outline" onClick={()=>setShowVenueMap(value=>!value)}>{showVenueMap?'Hide venue map':'Choose venue on map'}</button>
    {showVenueMap&&<VenueMap venues={filtered} point={cityCenters[draft.city_id]} selectVenue={id=>{const venue=options.find(item=>item.id===id);if(venue)selectVenue(venue)}}/>}
   </>:<p>No listed venue matches these selections.</p>}
   {place&&<p className="success"><strong>{place.name}</strong><br/>{place.address} · {place.sports.map(id=>catalog?.sports.find(item=>item.id===id)?.name??id).join(', ')} · {venueRate(place)}. Confirm availability with the venue.</p>}
   <button type="button" className="btn btn-outline" aria-expanded={showGoogle} onClick={()=>setShowGoogle(value=>!value)}>{showGoogle?'Hide Google Maps search':'Find a venue on Google Maps'}</button>
   {showGoogle&&<GoogleVenueSearch key={[draft.city_id,draft.locality,draft.sport_id].join(':')} city={draft.city_id} locality={draft.locality} sport={draft.sport_id} onSelect={selectVenue} onRequest={openRequest}/>}
   <button type="button" className="btn btn-soft" onClick={()=>openRequest(null)}>Can't find your venue? Request a venue</button>
   </>}
   {step===3&&<><label>Match date<input type="date" required min={today()} value={draft.date} onChange={e=>set('date',e.target.value)}/></label><div className="form-grid"><label>Start time (IST)<input required type="time" value={draft.start} onChange={e=>set('start',e.target.value)}/></label><label>End time (IST)<input required type="time" value={draft.end} onChange={e=>set('end',e.target.value)}/></label></div>{duration>0&&<p>{duration} minutes</p>}</>}
   {step===4&&<><label>Total players<input required type="number" min={2} max={100} value={draft.capacity} onChange={e=>set('capacity',+e.target.value)}/></label><label>Offline players already confirmed, excluding yourself<input required type="number" min={0} max={draft.capacity-Number(draft.host_playing)} value={draft.existing} onChange={e=>set('existing',+e.target.value)}/></label>{check('host_playing','I will play in this match')}<p>{Math.max(0,draft.capacity-draft.existing-Number(draft.host_playing))} spots available before other online joins</p>{check('waitlist','Allow a waiting list')}</>}
   {step===5&&<>{check('paid','Paid match')}{draft.paid&&<div className="form-grid"><label>Total venue cost (₹)<input required type="number" min={0} value={draft.venue_cost} onChange={e=>set('venue_cost',+e.target.value)}/></label><label>Cost per player (₹)<input required type="number" min={1} max={100000} value={draft.price} onChange={e=>set('price',+e.target.value)}/></label><button type="button" className="btn btn-soft" onClick={()=>set('price',Math.max(1,suggested))}>Use suggested {money(Math.max(1,suggested))} / player</button></div>}{field('equipment','Required equipment',0,500,true)}{field('rules','Match rules',0,1200,true)}{field('cancellation','Cancellation conditions',0,500,true)}</>}
   {step===6&&<div className="stack"><h2>{draft.title}</h2><p>{sport?.name} · {draft.skill}{draft.beginner?' · Beginner friendly':''}{draft.newcomer?' · Newcomer friendly':''}</p><p>{draft.description}</p><p>{place?.name} · {place?.address}</p><p>{draft.date} · {draft.start}–{draft.end} IST · {duration} min</p><p>{draft.existing+Number(draft.host_playing)}/{draft.capacity} confirmed · {draft.waitlist?'Waiting list enabled':'Waiting list disabled'} · {money(draft.paid?draft.price:0)} per player</p>{[draft.equipment,draft.rules,draft.cancellation].filter(Boolean).map((item,i)=><p key={i}>{item}</p>)}<p className="success">New matches are reviewed before publication. Changes to key details on approved matches require another review.</p></div>}
   <ErrorBox message={error}/><div className="button-row">{step>1&&<button type="button" className="btn btn-outline" onClick={()=>{setError('');setStep(step-1)}}><ArrowLeft size={17}/> Back</button>}<button className="btn btn-primary" disabled={busy}>{step<6?'Continue':match?'Save changes':'Submit for approval'} <ArrowRight size={17}/></button></div>
  </form>
  {request&&<Modal title="Request a venue" onClose={()=>setRequest(null)}><VenueRequestForm
   values={{city_id:draft.city_id,locality:draft.locality,sports:[draft.sport_id],google_place_id:request.placeId}}
   submitLabel="Submit request and save match draft" onSave={async venue=>{
    const result=await api<VenueSubmission>('/venue-requests','POST',{venue,draft:{id:requestDraftId.current,edit_match_id:match?.id??null,data:draft}})
    if(result.venue_id){
     const fresh=await api<{venues:Venue[]}>('/catalog')
     const existing=fresh.venues.find(item=>item.id===result.venue_id)
     if(!existing||existing.city_id!==draft.city_id||!existing.sports.includes(draft.sport_id))throw new Error('A listing already exists for this venue. Choose a different venue for this sport and city.')
     selectVenue(existing);setRequest(null);void refresh();notify('Existing venue selected');return
    }
    setRequest(null)
    notify(result.created?'Venue request submitted. Your match draft is saved.':'This venue already has a request under review. Your match draft is saved.')
    navigate('/my-matches?tab=venue-requests')
   }}/>
  </Modal>}
 </div>
}
export function HostPage() {
 const [params]=useSearchParams()
 const {catalog}=useStore()
 const draftId=params.get('draft')
 const saved=useData<SavedVenueDraft>(draftId?'/venue-match-drafts/'+draftId:null)
 const edit=saved.data?.edit_match_id??(!draftId?params.get('edit'):null)
 const {data,error,reload}=useData<Match>(edit?'/matches/'+edit:null)
 if(error||saved.error)return <div className="wrap page"><ErrorBox message={saved.error??error} retry={saved.error?saved.reload:reload}/></div>
 if(!catalog||edit&&!data||draftId&&!saved.data)return <div className="wrap page"><Skeleton/></div>
 return <HostForm key={draftId??edit??params.get('venue')??'new'} match={data} saved={saved.data} initialVenue={params.get('venue')??undefined}/>
}

const tabs=[['upcoming','Upcoming'],['hosted','Hosted'],['pending','Pending Approval'],['waiting','Waiting List'],['completed','Completed'],['cancelled','Cancelled'],['rejected','Rejected']]
export function MyMatches() {
 const {data,error,reload}=useData<Match[]>('/mine')
 const {personal,user}=useStore()
 const [params,setParams]=useSearchParams()
 const [calendar,setCalendar]=useState(false)
 const [leaving,setLeaving]=useState<Match|null>(null)
 const {act}=useAction()
 const [month,setMonth]=useState(()=>discoveryDay(new Date().toISOString()).slice(0,7))
 const tab=params.get('tab')??'upcoming'
 const valid=(m:Match)=>{
  const hosted=m.host_id===user?.id
  switch(tab){case 'hosted':return hosted;case 'pending':return hosted&&m.status==='pending';case 'rejected':return hosted&&m.status==='rejected'
   case 'waiting':return belongs(personal?.waiting,m.id)&&m.status==='approved'
   case 'completed':return m.status==='completed'||m.status==='approved'&&+new Date(m.ends_at)<Date.now()
   case 'cancelled':return m.status==='cancelled';default:return m.status==='approved'&&+new Date(m.ends_at)>Date.now()&&(hosted||belongs(personal?.joined,m.id))}
 }
 const matches=data?.filter(valid)??[]
 function shift(delta:number){
  const [y,m]=month.split('-').map(Number)
  const value=new Date(Date.UTC(y,m-1+delta,1))
  setMonth(value.toISOString().slice(0,7))
 }
 const [y,m]=month.split('-').map(Number)
 const firstDay=new Date(y,m-1,1).getDay()
 const days=new Date(y,m,0).getDate()
 return <div className="wrap page"><Header title="My Matches" action={<Link to="/host-match" className="btn btn-primary"><Plus size={18}/> Host a Match</Link>}/>
  <div className="results-bar"><div className="tabs" role="group" aria-label="Match status">{[...tabs,['venue-requests','My Venue Requests']].map(([key,value])=><button key={key} className={tab===key?'active':''} aria-pressed={tab===key} onClick={()=>setParams({tab:key})}>{value}</button>)}</div>{tab!=='venue-requests'&&<button className="btn btn-outline btn-small" onClick={()=>setCalendar(!calendar)}><CalendarDays size={17}/> {calendar?'List view':'Calendar view'}</button>}</div>
  {tab==='venue-requests'?<MyVenueRequests/>:<>
  <ErrorBox message={error} retry={reload}/>{calendar?<div className="surface calendar"><div className="results-bar"><button className="icon-button" aria-label="Previous month" onClick={()=>shift(-1)}><ArrowLeft size={18}/></button><h2>{new Date(y,m-1,1).toLocaleDateString('en-IN',{month:'long',year:'numeric'})}</h2><button className="icon-button" aria-label="Next month" onClick={()=>shift(1)}><ArrowRight size={18}/></button></div><div className="calendar-grid">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day=><strong key={day}>{day}</strong>)}{Array.from({length:firstDay},(_,i)=><div key={'blank'+i}/>)}{Array.from({length:days},(_,i)=>{const key=month+'-'+String(i+1).padStart(2,'0');return <div key={key} className="calendar-day"><span>{i+1}</span>{matches.filter(item=>discoveryDay(item.starts_at)===key).map(item=><Link key={item.id} to={'/matches/'+item.id}>{item.title}</Link>)}</div>})}</div></div>:!data&&!error?<Skeleton/>:matches.length?<div className="stack">{matches.map(match=><article key={match.id} className="surface match-row"><div><Status match={match}/><h3><Link to={'/matches/'+match.id}>{match.title}</Link></h3><p>{match.venue_name} · {dateText(match.starts_at)} · {timeRange(match)}</p>{match.rejection&&match.host_id===user?.id&&<p className="error">{match.rejection}</p>}</div><div className="button-row"><Link className="btn btn-soft btn-small" to={'/matches/'+match.id}>View details</Link>{match.host_id===user?.id?<Link className="btn btn-outline btn-small" to={'/matches/'+match.id+'/manage'}>Manage</Link>:<><Directions address={match.venue_name+', '+ match.address} location={match}/>{belongs(personal?.joined,match.id)&&<button onClick={()=>downloadCalendar(match)} className="btn btn-outline btn-small">Add to calendar</button>}{belongs(personal?.joined,match.id)&&isUpcoming(match)&&<button className="btn btn-outline btn-small" onClick={()=>setLeaving(match)}>Leave match</button>}</>}</div></article>)}</div>:<Empty title="No matches in this view" action={<Link className="btn btn-soft" to={tab==='hosted'||tab==='pending'?'/host-match':'/explore'}>{tab==='hosted'||tab==='pending'?'Host a match':'Explore matches'}</Link>}/>}
  {leaving&&<Modal title={'Leave '+leaving.title+'?'} onClose={()=>setLeaving(null)}><p>Your slot will become available to other players.</p><button className="btn btn-danger spaced" onClick={async()=>{if(await act('/matches/'+leaving.id+'/participation',{action:'leave'},'You left the match')){reload();setLeaving(null)}}}>Confirm leave</button></Modal>}</>}
 </div>
}

export function ManageMatch() {
 const {id}=useParams()
 const {data,error,reload}=useData<{match:Match;players:Player[];waiting:Player[]}>('/matches/'+id+'/manage')
 const {act}=useAction()
 const [cancel,setCancel]=useState(false)
 const [update,setUpdate]=useState('')
 async function save(input:unknown,message:string){const ok=await act('/matches/'+id+'/manage',input,message);if(ok)reload();return ok}
 if(!data)return <div className="wrap page"><ErrorBox message={error} retry={reload}/>{!error&&<Skeleton/>}</div>
 const {match,players,waiting}=data
 return <div className="wrap page narrow"><Header title={match.title} description="Manage players, approval status and updates."/><section className="surface stack"><Status match={match}/>{match.rejection&&<ErrorBox message={match.rejection}/>}
  <div className="button-row"><Link className="btn btn-soft" to={'/matches/'+id}>View match</Link>{!['completed','cancelled'].includes(match.status)&&<><Link className="btn btn-outline" to={'/host-match?edit='+id}>Edit match</Link><button className="btn btn-danger" onClick={()=>setCancel(true)}>Cancel match</button></>}{match.status==='approved'&&+new Date(match.starts_at)<=Date.now()&&<button className="btn btn-primary" onClick={()=>void save({action:'complete'},'Match completed')}>Mark completed</button>}</div></section>
  <section className="surface spaced stack"><h2>Confirmed players</h2>{players.length?players.map(player=><div className="person-row" key={player.id}><Avatar name={player.name} src={player.avatar}/><strong>{player.name}</strong>{['approved','completed'].includes(match.status)&&<label className="check"><input type="checkbox" checked={player.attended??false} onChange={e=>void save({action:'attendance',player:player.id,attended:e.target.checked},'Attendance saved')}/>Attended</label>}</div>):<p>No online participants yet.</p>}</section>
  <section className="surface spaced stack"><h2>Waiting list</h2>{waiting.length?waiting.map(player=><div className="person-row" key={player.id}><span>{player.name}</span><button className="btn btn-soft btn-small" onClick={()=>void save({action:'remove-waiting',player:player.id},'Waiting list updated')}>Remove</button></div>):<p>No one is waiting.</p>}</section>
  {match.status==='approved'&&<form className="surface form-stack spaced" onSubmit={async e=>{e.preventDefault();if(await save({action:'update',body:update},'Match update sent'))setUpdate('')}}><h2>Send match update</h2><label>Update for confirmed players<textarea required minLength={2} maxLength={800} value={update} onChange={e=>setUpdate(e.target.value)}/></label><div className="button-row"><button className="btn btn-primary">Send update</button><Link to={'/matches/'+id+'/chat'} className="btn btn-outline">Open chat</Link></div></form>}
  {cancel&&<Modal title="Cancel this match?" onClose={()=>setCancel(false)}><p>Confirmed and waiting players will be notified.</p><button className="btn btn-danger spaced" onClick={async()=>{if(await save({action:'cancel'},'Match cancelled'))setCancel(false)}}>Cancel match</button></Modal>}
 </div>
}

type Message={id:string;user_id:string|null;body:string;name:string;avatar:string|null;announcement:boolean;created_at:string}
export function Chat() {
 const {id}=useParams()
 const {data,error,reload}=useData<{messages:Message[];muted:boolean}>('/matches/'+id+'/chat')
 const {data:match}=useData<Match>('/matches/'+id)
 const {user}=useStore()
 const {act}=useAction()
 const [message,setMessage]=useState('')
 const ready=Boolean(data)
 useEffect(()=>{
  if(!ready)return
  const source=new EventSource('/api/matches/'+id+'/chat/events')
  source.onmessage=reload
  return ()=>source.close()
 },[id,ready,reload])
 return <div className="wrap page narrow"><Header title="Match Chat" description={match?.title} action={<Link to={'/matches/'+id} className="btn btn-outline">Match details</Link>}/><ErrorBox message={error} retry={reload}/>
  {data&&<section className="surface stack"><div className="safety-note"><ShieldCheck size={20}/><p>Keep the conversation about this game. Meet at the listed venue and keep contact details private.</p></div>
  <button className="btn btn-outline" onClick={async()=>{if(await act('/matches/'+id+'/mute',{muted:!data.muted},data.muted?'Chat unmuted':'Chat muted'))reload()}}><BellOff size={16}/> {data.muted?'Unmute chat':'Mute chat'}</button>
  <div role="log" aria-label="Chat messages" className="chat-log">{data.messages.length?data.messages.map(item=><article className={'chat-message '+(item.announcement?'announcement':'')} key={item.id}><Avatar name={item.name} src={item.avatar}/><div><strong>{item.announcement?'Host update · ':''}{item.name}</strong> <small>{dateText(item.created_at)} {timeText(item.created_at)}</small><p>{item.body}</p><div className="chips">{item.user_id!==user?.id&&<><Link to={'/my-reports?target='+encodeURIComponent('/matches/'+id+'/chat/'+item.id)}>Report</Link>{item.user_id&&<button className="text-link" onClick={async()=>{if(await act('/blocks/'+item.user_id,{block:true},'Player blocked'))reload()}}>Block</button>}</>}{match?.host_id===user?.id&&<button className="text-link" onClick={async()=>{if(await act('/matches/'+id+'/chat/'+item.id,undefined,'Message removed','DELETE'))reload()}}>Remove</button>}</div></div></article>):<Empty title="No messages yet" body="Say hello to your teammates."/>}</div>
  <form className="chat-send" onSubmit={async e=>{e.preventDefault();if(await act('/matches/'+id+'/chat',{body:message},'')){setMessage('');reload()}}}><input aria-label="Message" required maxLength={800} placeholder="Write a message…" value={message} onChange={e=>setMessage(e.target.value)}/><button className="btn btn-primary"><Send size={17}/> Send</button></form></section>}
 </div>
}

