import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api, useData, useStore } from './state'
import { dateText, dayKey, money, timeKey, timeRange, type Match, type Player } from './model'
import { Avatar, ErrorBox, Skeleton, SlotBar, Status, readPicture } from './ui'

type Save=(payload:unknown)=>Promise<boolean>
export function UserDetails({id,canModerate,onSave}:{id:string;canModerate:boolean;onSave:Save}) {
 type Record={name:string;full_name:string|null;email:string|null;admin_username:string|null;city_name:string|null;locality:string;bio:string;avatar:string|null;role:string;
  verified:boolean;suspended:boolean;onboarded:boolean;deactivated_at:string|null;created_at:string;sports:{name:string;level:string}[];
  participation:{id:string;title:string;starts_at:string;status:string;participation:string|null;attended:boolean|null}[];
  history:{action:string;detail:string;created_at:string}[]}
 const {data:user,error,reload}=useData<Record>('/admin/users/'+id)
 const [pending,setPending]=useState(false)
 const lock=useRef(false)
 async function submit(event:FormEvent<HTMLFormElement>) {
  event.preventDefault()
  if(lock.current)return
  lock.current=true;setPending(true)
  const data=new FormData(event.currentTarget)
  try{await onSave({id,action:'warn',reason:data.get('reason')})}
  finally{lock.current=false;setPending(false)}
 }
 if(!user)return error?<ErrorBox message={error} retry={reload}/>:<Skeleton/>
 return <div className="stack">
  <div className="button-row"><Avatar name={user.name} src={user.avatar}/>
   <div><strong>{user.full_name||user.name}</strong><p>{user.admin_username??user.email}</p>{user.email&&<small>{user.verified?'Verified email':'Unverified email'}</small>}</div>
   <span className={'badge '+(user.suspended?'danger':'good')}>{user.suspended?'Suspended':user.deactivated_at?'Deactivated':user.onboarded?'Active':'Onboarding'}</span>
  </div>
  <p>{user.city_name??'City not set'}{user.locality?' · '+user.locality:''} · Joined {dateText(user.created_at)}</p>
  {user.bio&&<p>{user.bio}</p>}
  <div className="chips">{user.sports.map(item=><span className="tag" key={item.name}>{item.name} · {item.level}</span>)}</div>
  <h3>Match participation</h3>
  {user.participation.length?user.participation.map(item=><div className="person-row" key={item.id}><div><strong>{item.title}</strong><small>{dateText(item.starts_at)} · {item.status}</small></div><span className="tag">{item.participation==='left'?'Left':item.attended?'Attended':item.participation==='confirmed'?'Confirmed':'Host'}</span></div>):<p>No hosted or joined matches.</p>}
  {user.history.length>0&&<><h3>Moderation history</h3>{user.history.map((item,index)=><p key={index}>{dateText(item.created_at)} · {item.detail}</p>)}</>}
  {user.role==='user'&&canModerate&&<form className="form-stack" onSubmit={submit}><h3>Issue a warning</h3><label>Message for player<textarea rows={3} name="reason" required minLength={5} maxLength={500}/></label><button disabled={pending} className="btn btn-danger">Send warning</button></form>}
 </div>
}

type Detail=Match&{private_host_name:string|null;waiting:Player[]}
export function AdminMatchDetail({id,review,onEdited}:{id:string;review:Save;onEdited:()=>void}) {
 const {data:match,error,reload}=useData<Detail>('/admin/matches/'+id)
 const [edit,setEdit]=useState(false)
 const [pending,setPending]=useState(false)
 const [cancel,setCancel]=useState(false)
 const busy=useRef(false)
 async function change(payload:unknown) {
  if(busy.current)return
  busy.current=true;setPending(true)
  try{await review(payload)}
  finally{busy.current=false;setPending(false)}
 }
 if(!match)return error?<ErrorBox message={error} retry={reload}/>:<Skeleton/>
 if(edit)return <EditMatch match={match} back={()=>setEdit(false)} onEdited={onEdited}/>
 const canEdit=['approved','pending','rejected'].includes(match.status)&&+new Date(match.starts_at)>Date.now()
 return <div className="stack">
  <Status match={match}/>
  <p>{match.description}</p>
  <p>{match.sport_name} · {match.skill} · Hosted by {match.private_host_name??'Former player'}</p>
  <p>{match.venue_name} · {match.address} · {dateText(match.starts_at)} · {timeRange(match)}</p>
  <p>{money(match.price)}{match.price?' / player':''} · {match.beginner?' Beginner-friendly.':''}{match.newcomer?' Newcomer-friendly.':''}</p>
  <SlotBar item={match} label="confirmed"/>
  {match.rules&&<><h3>Rules</h3><p>{match.rules}</p></>}
  {match.equipment&&<><h3>Equipment</h3><p>{match.equipment}</p></>}
  {match.cancellation&&<><h3>Cancellation</h3><p>{match.cancellation}</p></>}
  {match.rejection&&<ErrorBox message={match.rejection}/>}
  <h3>Registered participants</h3>
  {match.participants?.length?match.participants.map(player=><div className="person-row" key={player.id}><span>{player.name}</span><span>{player.attended===true?'Attended':player.attended===false?'Absent':'Confirmed'}</span></div>):<p>No online players have confirmed.</p>}
  {match.waiting.length>0&&<p>{match.waiting.length} waiting for a slot</p>}
  <div className="button-row">{canEdit&&<button className="btn btn-outline" onClick={()=>setEdit(true)}>Edit match and capacity</button>}
   {match.status==='approved'&&<button className="btn btn-danger" onClick={()=>setCancel(!cancel)}>{cancel?'Back':'Cancel match'}</button>}
   {match.status==='approved'&&match.published_at&&<Link className="text-link" to={'/matches/'+id}>View public listing</Link>}</div>
  {cancel&&<div className="stack"><p>Confirmed players and the waiting list will be notified.</p><button disabled={pending} className="btn btn-danger" onClick={()=>void change({id,status:'cancelled'})}>Confirm cancellation</button></div>}
  {match.status==='pending'&&<>
   <button className="btn btn-primary" disabled={pending} onClick={()=>void change({id,status:'approved'})}>Approve match</button>
   <form className="form-stack" onSubmit={event=>{event.preventDefault();void change({id,status:'rejected',reason:new FormData(event.currentTarget).get('reason')})}}>
    <label>Private reason for rejection<textarea name="reason" required maxLength={500}/></label><button className="btn btn-danger" disabled={pending}>Reject match</button>
   </form>
  </>}
 </div>
}

function EditMatch({match,back,onEdited}:{match:Detail;back:()=>void;onEdited:()=>void}) {
 const {catalog}=useStore()
 const [sport,setSport]=useState(match.sport_id)
 const [error,setError]=useState('')
 const [pending,setPending]=useState(false)
 const lock=useRef(false)
 const venueOptions=catalog?.venues.filter(venue=>venue.sports.includes(sport))??[]
 const sportOptions=catalog?.sports.find(item=>item.id===sport)?.levels??[]
 const date=dayKey(match.starts_at)
 const field=(label:string,name:string,value:string|number,extra:React.InputHTMLAttributes<HTMLInputElement>={})=>
  <label>{label}<input required name={name} defaultValue={value} {...extra}/></label>
 const check=(label:string,name:string,value:boolean)=><label className="check"><input type="checkbox" name={name} defaultChecked={value}/>{label}</label>
 async function submit(event:FormEvent<HTMLFormElement>) {
  event.preventDefault()
  if(lock.current)return
  lock.current=true;setPending(true);setError('')
  const form=new FormData(event.currentTarget)
  const val=(key:string)=>String(form.get(key)??'')
  try {
   const request={
    title:val('title'),sport_id:sport,venue_id:val('venue_id'),skill:val('skill'),
    starts_at:new Date(val('date')+'T'+val('start')+':00+05:30').toISOString(),
    ends_at:new Date(val('date')+'T'+val('end')+':00+05:30').toISOString(),
    description:val('description'),equipment:val('equipment'),rules:val('rules'),cancellation:val('cancellation'),
    capacity:+val('capacity'),existing:+val('existing'),price:+val('price'),venue_cost:+val('venue_cost'),
    waitlist:form.has('waitlist'),beginner:form.has('beginner'),newcomer:form.has('newcomer'),
    host_playing:match.host_id?form.has('host_playing'):undefined
   }
   await api('/admin/matches/'+match.id,'PUT',request)
   onEdited()
  }catch(cause){setError((cause as Error).message)}
  finally{lock.current=false;setPending(false)}
 }
 return <form className="form-stack" onSubmit={submit}>
  {field('Match title','title',match.title,{minLength:4,maxLength:100})}
  <label>Sport<select value={sport} onChange={e=>setSport(e.target.value)} required><option value="">Select sport</option>{catalog?.sports.map(item=><option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
  <label>Venue<select key={sport+'-venue'} name="venue_id" defaultValue={sport===match.sport_id?match.venue_id:''} required><option value="">Select venue</option>{venueOptions.map(item=><option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
  <label>Skill level<select key={sport+'-skill'} name="skill" defaultValue={sport===match.sport_id?match.skill:''} required><option value="">Select skill</option>{sportOptions.map(item=><option key={item}>{item}</option>)}</select></label>
  <div className="form-grid">{field('Match date','date',date,{type:'date'})}{field('Start time (IST)','start',timeKey(match.starts_at),{type:'time'})}{field('End time (IST)','end',timeKey(match.ends_at),{type:'time'})}
   {field('Total capacity','capacity',match.capacity,{type:'number',min:2,max:100})}{field('Offline confirmed players (excluding the host)','existing',match.existing??0,{type:'number',min:0,max:100})}
   {field('Cost per player (₹)','price',match.price,{type:'number',min:0,max:100000})}{field('Venue cost (₹)','venue_cost',match.venue_cost??0,{type:'number',min:0,max:1000000})}</div>
  <label>Description<textarea name="description" defaultValue={match.description} required minLength={10} maxLength={1600}/></label>
  <label>Equipment<textarea name="equipment" defaultValue={match.equipment} maxLength={500}/></label>
  <label>Rules<textarea name="rules" defaultValue={match.rules} maxLength={1200}/></label>
  <label>Cancellation<textarea name="cancellation" defaultValue={match.cancellation} maxLength={500}/></label>
  {check('Allow a waiting list','waitlist',match.waitlist)}{check('Beginner friendly','beginner',match.beginner)}{check('Newcomer friendly','newcomer',match.newcomer)}
  {match.host_id&&check('The host is playing','host_playing',Boolean(match.host_playing))}
  <ErrorBox message={error}/><div className="button-row"><button type="button" onClick={back} className="btn btn-outline">Back</button><button className="btn btn-primary" disabled={pending}>Save match changes</button></div>
 </form>
}

export function ListingForm({children,label='Upload image',submit,onSave}:{
 children:ReactNode;label?:string;submit:string;onSave:(form:FormData,image:string|null)=>Promise<boolean>
}) {
 const [error,setError]=useState('')
 const [busy,setBusy]=useState(false)
 const lock=useRef(false)
 async function submitForm(event:FormEvent<HTMLFormElement>) {
  event.preventDefault()
  if(lock.current)return
  lock.current=true;setError('');setBusy(true)
  const form=new FormData(event.currentTarget)
  const upload=form.get('upload')
  try {
   const image=await readPicture(upload instanceof File&&upload.size?upload:undefined)
   await onSave(form,image)
  }catch(cause){setError((cause as Error).message)}
  finally{lock.current=false;setBusy(false)}
 }
 return <form className="form-stack" onSubmit={submitForm}>{children}
  <label>{label}<input type="file" name="upload" accept="image/png,image/jpeg,image/webp"/></label>
  <ErrorBox message={error}/><button className="btn btn-primary" disabled={busy}>{busy?'Saving?':submit}</button>
 </form>
}
