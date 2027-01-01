import { ThemeToggle } from './theme'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Activity, BarChart3, Bell, CalendarDays, Flag, LayoutDashboard, LogOut, MapPin, Megaphone, Plus, Search, Settings2, Shapes, ShieldCheck, Users, UsersRound } from 'lucide-react'
import { AuthPage } from './account'
import { AdminSupport, useSupportCount } from './admin-support'
import { AdminBookings } from './admin-bookings'
import { VenueLocationFields } from './venue-editor'
import { AdminVenueRequests } from './venue-requests'
import { venueRate } from './model'
import { AdminMatchDetail, ListingForm, UserDetails } from './admin-records'
import { api, useData, useStore } from './state'
import { dateText, dayKey, money, timeKey, timeText, type City, type Match, type Pool, type Sport, type Venue } from './model'
import { Avatar, Brand, Empty, ErrorBox, Header, Modal, Skeleton, Status } from './ui'

const pages=[
 ['dashboard','Dashboard',LayoutDashboard,'Monitor activity across the SlotIn community.'],
 ['users','Users',Users,'Manage player accounts and access.'],
 ['matches','Matches',CalendarDays,'Review hosted games and monitor participation.'],
 ['venues','Venues',MapPin,'Maintain the venues players can discover and use to host matches.'],
 ['bookings','Bookings',CalendarDays,'Manage reservations, facility hours and blocked times.'],
 ['categories','Categories',Shapes,'Configure sports, default player counts and skill levels.'],
 ['newcomer-pools','Newcomer Pools',UsersRound,'Organize groups and assign beginner-friendly matches.'],
 ['reports','Reports',Flag,'Review player reports and share the outcome with reporters.'],
 ['analytics','Analytics',BarChart3,'Understand participation, popular sports and playing times.'],
 ['announcements','Announcements',Megaphone,'Publish updates to selected cities and audiences.'],
 ['settings','Settings',Settings2,'Manage supported cities, support contact and staff roles.'],
 ['support','Support Inbox',Flag,'Review enquiries and reply to visitors.'],
] as const
type Area=typeof pages[number][0]
type UserRow={id:string;name:string;email:string|null;admin_username:string|null;city_id:string|null;created_at:string;suspended:boolean;onboarded:boolean;deactivated_at:string|null;role:string;hosted:number;sports:string[]}
type Report={id:string;category:string;description:string;target:string|null;status:string;note:string;created_at:string;has_evidence:boolean;reporter:string|null}
type Broadcast={id:string;title:string;body:string;city_id:string|null;audience:string;published:boolean;created_at:string}
type Chart={name:string;count:number}
type Metrics={totals:Record<string,number>;sports:Chart[];cities:Chart[];hours:{hour:number;count:number}[];timeline:{day:string;matches:number;registrations:number}[];activity:{action:string;target:string;created_at:string}[]}
const slug=(name:string)=>name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
const makeId=(name:string)=>slug(name||'listing').slice(0,62)+'-'+crypto.randomUUID().slice(0,8)
const read=(form:HTMLFormElement)=>Object.fromEntries(new FormData(form)) as Record<string,string>
const split=(value:string)=>value.split(',').map(item=>item.trim()).filter(Boolean)
const textInput=(label:string,name:string,value='',type='text',required=true)=><label>{label}<input type={type} name={name} defaultValue={value} required={required}/></label>
const check=(label:string,name:string,checked=true)=><label className="check"><input type="checkbox" name={name} defaultChecked={checked}/>{label}</label>

export function AdminRoute({login=false}:{login?:boolean}) {
 const {admin,refreshSession}=useStore()
 const [ready,setReady]=useState(false)
 useEffect(()=>{let live=true;void refreshSession(true).catch(()=>undefined).finally(()=>{if(live)setReady(true)});return()=>{live=false}},[refreshSession])
 if(login)return admin?<Navigate to="/admin/dashboard" replace/>:<AuthPage admin kind="login"/>
 if(!ready&&!admin)return <div className="wrap page"><Skeleton branded/></div>
 return admin?<Admin/>:<Navigate to="/admin/login" replace/>
}
function Admin() {
 const {area:routeArea='dashboard'}=useParams()
 const {admin,refreshSession,notify,refresh}=useStore()
 const {data:access,error:accessError}=useData<string[]>('/admin/access')
 const unreadSupport=useSupportCount(Boolean(access?.includes('support')))
 const {data:venueNotices}=useData<{count:number}>(access?.includes('venues')?'/admin/venue-requests/notices':null)
 const [params,setParams]=useSearchParams()
 const area=routeArea==='dashboard'&&params.get('section')==='bookings'?'bookings':routeArea
 const venueTab=params.get('review')?'open':params.get('section')??'active'
 const [range,setRange]=useState<{from:string;to:string}>({from:'',to:''})
 const [rangeError,setRangeError]=useState('')
 const filteredArea=area==='dashboard'||area==='analytics'
 const dates=new URLSearchParams(Object.entries(range).filter(([,value])=>value))
 const {data,error,reload}=useData<unknown>(access?.includes(area)&&area!=='support'&&area!=='bookings'?'/admin/'+area+(filteredArea&&dates.size?'?'+dates:''):null)
 const saving=useRef(false)
 const [query,setQuery]=useState('')
 const [tab,setTab]=useState('all')
 const [modal,setModal]=useState<{title:string;body:ReactNode}|null>(null)
 const navigate=useNavigate()
 const page=pages.find(item=>item[0]===area)
 useEffect(()=>{setQuery('');setTab('all');setModal(null)},[area])
 async function logout(){
  try{await api('/auth/logout','POST',{admin:true});await refreshSession(true);navigate('/admin/login')}
  catch(error){notify((error as Error).message)}
 }
 async function save(payload:unknown,override?:Area){
  if(saving.current)return false
  saving.current=true
  try{await api('/admin/'+(override??area),'POST',payload);reload();await refresh();notify('Changes saved');setModal(null);return true}
  catch(error){notify((error as Error).message);return false}
  finally{saving.current=false}
 }
 const matchesQuery=(...values:(string|null|undefined)[])=>values.join(' ').toLowerCase().includes(query.trim().toLowerCase())
 return <div className="admin-layout"><aside className="admin-sidebar"><Brand admin/><nav aria-label="Admin navigation">{pages.filter(page=>access?.includes(page[0])).map(([id,label,Icon])=><Link key={id} to={id==='bookings'?'/admin/dashboard?section=bookings':'/admin/'+id} className={id===area?'active':undefined} aria-current={id===area?'page':undefined}><Icon size={19}/>{label}{id==='venues'&&venueNotices!=null&&venueNotices.count>0&&<span className="badge neutral" aria-label={venueNotices.count+' pending venue requests'}>{venueNotices.count}</span>}{id==='support'&&unreadSupport>0&&<span className="badge neutral" aria-label={unreadSupport+' unread enquiries'}>{unreadSupport}</span>}</Link>)}</nav><div className="admin-side-footer"><strong>SlotIn Operations</strong><Link className="text-link" to="/">Player website <span aria-hidden="true">↗</span></Link><button className="text-link" onClick={()=>void logout()}><LogOut size={16}/> Log out</button></div></aside>
  <main className="admin-content"><div className="admin-top"><Header title={page?.[1]??'Admin'} description={page?.[3]}/><div className="button-row"><ThemeToggle compact label="Admin header theme"/>{!['dashboard','analytics'].includes(area)&&<label className="search-field"><Search size={18}/><input aria-label="Search admin records" type="search" placeholder="Search records…" value={query} onChange={e=>setQuery(e.target.value)}/></label>}<Link to="/admin/reports" className="icon-button ring-button" aria-label="Review reports"><Bell size={18}/></Link><Avatar name={admin?.name??'Admin'} src={admin?.avatar}/></div></div>
  {filteredArea&&access?.includes(area)&&<form className="surface venue-filter" onSubmit={event=>{
   event.preventDefault();const next=read(event.currentTarget)
   if(next.from&&next.to&&next.from>next.to){setRangeError('Choose a valid date range.');return}
   setRangeError('');setRange({from:next.from,to:next.to})
  }}>
   {textInput('From (IST)','from',range.from,'date',false)}{textInput('To (IST)','to',range.to,'date',false)}
   <div className="button-row"><button className="btn btn-primary">Apply range</button><button type="reset" className="btn btn-outline" onClick={event=>{
    event.preventDefault()
    const form=event.currentTarget.form
    if(form){const from=form.elements.namedItem('from') as HTMLInputElement;const to=form.elements.namedItem('to') as HTMLInputElement;from.value='';to.value=''}
    setRange({from:'',to:''});setRangeError('')
   }}>Clear range</button></div><ErrorBox message={rangeError}/>
  </form>}
  <ErrorBox message={error??accessError} retry={reload}/>
  {access&&!access.includes(area)?<Empty title="Access denied" body="This section is unavailable for your role." action={<Link className="btn btn-soft" to="/admin/dashboard">Go to Dashboard</Link>}/>:area==='support'&&access?.includes(area)?<AdminSupport query={query}/>:area==='bookings'&&access?.includes(area)?<AdminBookings query={query}/>:data===undefined?!error&&!accessError&&<Skeleton/>:<>
   {(area==='dashboard'||area==='analytics')&&<AdminMetrics data={data as Metrics}/>}
   {area==='users'&&<AdminUsers items={(data as UserRow[]).filter(u=>matchesQuery(u.name,u.admin_username,u.email,u.role))} show={setModal} save={save}/>}
   {area==='matches'&&<><div className="tabs">{matchTabs.map(([key,label])=>
    <button aria-pressed={tab===key} className={tab===key?'active':''} onClick={()=>setTab(key)} key={key}>{label} ({(data as Match[]).filter(match=>inMatchTab(match,key)).length})</button>
   )}</div>
    <Table headings={['Match','Host','Venue','Date & time','Slots filled','Status','Actions']} rows={(data as (Match&{private_host_name:string})[]).filter(match=>inMatchTab(match,tab)&&matchesQuery(match.title,match.venue_name,match.private_host_name)).map(match=>[
     match.id,<><strong>{match.title}</strong><small>{match.sport_name}</small></>,match.private_host_name??'?',match.venue_name,
     dateText(match.starts_at)+' ? '+timeText(match.starts_at),match.filled+'/'+match.capacity,<Status match={match}/>,
     <button className="btn btn-soft btn-small" onClick={()=>setModal({title:match.title,body:<AdminMatchDetail id={match.id} review={save} onEdited={()=>{
      reload();void refresh();notify('Match updated');setModal(null)
     }}/>})}>{match.status==='pending'?'Review':'Details'}</button>
    ])}/></>}
   {area==='venues'&&<>
    <div className="tabs" role="group" aria-label="Venue management">
     {[['active','Active Venues'],['inactive','Inactive Venues'],['open','Pending Requests'],['approved','Approved Requests'],['rejected','Rejected Requests']].map(([value,label])=>
      <button key={value} className={venueTab===value?'active':''} aria-pressed={venueTab===value} onClick={()=>setParams(value==='active'?{}:{section:value})}>
       {label}{value==='open'&&venueNotices?.count?' ('+venueNotices.count+')':''}
      </button>)}
    </div>
    {venueTab==='open'||venueTab==='approved'||venueTab==='rejected'?<AdminVenueRequests tab={venueTab} query={query}/>:
     <AdminVenues items={(data as Venue[]).filter(v=>v.active===(venueTab!=='inactive')&&matchesQuery(v.name,v.locality,v.city_name))} show={setModal} save={save}/>}
   </>}
   {area==='categories'&&<AdminCategories items={(data as Sport[]).filter(v=>matchesQuery(v.name))} show={setModal} save={save}/>}
   {area==='newcomer-pools'&&<AdminPools items={(data as Pool[]).filter(p=>matchesQuery(p.name,p.locality,p.sport_name))} show={setModal} save={save}/>}
   {area==='reports'&&<Table headings={['Category','Reported by','Received','Status','Actions']} rows={(data as Report[]).filter(r=>matchesQuery(r.category,r.description,r.reporter,r.status)).map(report=>[report.id,report.category,report.reporter??'Former player',dateText(report.created_at),<span className="badge neutral">{report.status}</span>,<button className="btn btn-soft btn-small" onClick={()=>setModal({title:report.category,body:<form className="form-stack" onSubmit={e=>{e.preventDefault();void save({id:report.id,...read(e.currentTarget)})}}><p>{report.description}</p>{report.target&&<code>{report.target}</code>}{report.has_evidence&&<a className="text-link" href={'/api/admin/reports/'+report.id+'/evidence'}>Download supporting screenshot</a>}<label>Status<select name="status" defaultValue={report.status}>{['open','reviewing','resolved','dismissed'].map(s=><option key={s}>{s}</option>)}</select></label><label>Message for reporter<textarea name="note" maxLength={1000} defaultValue={report.note}/></label><button className="btn btn-primary">Save review</button></form>})}>Review report</button>])}/>}
   {area==='announcements'&&<AdminAnnouncements items={(data as Broadcast[]).filter(item=>matchesQuery(item.title,item.body))} save={save} show={setModal}/>}
   {area==='settings'&&<AdminSettings config={data as {items:City[];config:{key:string;value:string}[]}} query={query} show={setModal} save={save}/>}
  </>}
  </main>{modal&&<Modal title={modal.title} onClose={()=>setModal(null)}>{modal.body}</Modal>}
 </div>
}
function Table({headings,rows}:{headings:string[];rows:ReactNode[][]}) {
 return rows.length?<div className="admin-table"><table><thead><tr>{headings.map(item=><th key={item} scope="col">{item}</th>)}</tr></thead><tbody>{rows.map(([id,...values])=><tr key={String(id)}>{values.map((item,i)=><td key={i}>{item}</td>)}</tr>)}</tbody></table></div>:<Empty title="No matching records"/>
}
type Show=(value:{title:string;body:ReactNode})=>void
type Save=(payload:unknown)=>Promise<boolean>
function AdminMetrics({data}:{data:Metrics}) {
 const icons=[Users,CalendarDays,Activity,ShieldCheck,Flag,MapPin]
 const labels:Record<string,string>={users:'Registered users',active_users:'Active users',matches:'Total matches',participants:'Confirmed joins',
  pending:'Pending matches',upcoming:'Upcoming matches',completed:'Completed matches',reports:'Pending reports',venues:'Total venues',
  categories:'Sports categories',newcomers:'Newcomer registrations',fill_rate:'Average fill rate'}
 function chart(label:string,entries:Chart[]) {
  const max=Math.max(1,...entries.map(i=>i.count))
  return <section className="surface stack"><h2>{label}</h2>{entries.length?entries.map(item=><div className="admin-chart-row" key={item.name}><span>{item.name}</span><progress value={item.count} max={max} aria-label={item.name}/><strong>{item.count}</strong></div>):<p>No records yet.</p>}</section>
 }
 return <><div className="admin-kpis spaced">{Object.entries(data.totals).map(([key,value],i)=>{const Icon=icons[i%icons.length];return <article className="surface" key={key}><span className="mini-icon"><Icon size={21}/></span><p>{labels[key]}</p><h2>{value.toLocaleString('en-IN')}{key==='fill_rate'?'%':''}</h2></article>})}</div><div className="two-grid spaced"><section className="surface stack"><h2>Matches and registrations</h2>{data.timeline.length?<Table headings={['Date','Matches','Registrations']} rows={data.timeline.map(item=>[item.day,dateText(item.day+'T12:00:00+05:30'),item.matches,item.registrations])}/>:<p>No activity in this range.</p>}</section>{chart('Matches by sport',data.sports)}{chart('City-wise newcomer activity',data.cities)}{chart('Peak playing times (IST)',data.hours.map(h=>({name:String(h.hour).padStart(2,'0')+':00',count:h.count})))}<section className="surface stack"><h2>Latest admin activity</h2>{data.activity.length?data.activity.map((item,i)=><p key={i}>{dateText(item.created_at)} · {item.action} · {item.target}</p>):<p>No admin activity yet.</p>}</section></div></>
}

const matchTabs=[['all','All Matches'],['pending','Pending Approval'],['approved','Approved'],['upcoming','Upcoming'],
 ['live','Live'],['completed','Completed'],['rejected','Rejected'],['cancelled','Cancelled']]
function inMatchTab(match:Match,tab:string) {
 const now=Date.now()
 const start=+new Date(match.starts_at)
 const end=+new Date(match.ends_at)
 if(tab==='all')return true
 if(tab==='upcoming')return match.status==='approved'&&start>now
 if(tab==='live')return match.status==='approved'&&start<=now&&end>now
 if(tab==='completed')return match.status==='completed'||match.status==='approved'&&end<=now
 return match.status===tab
}

function AdminUsers({items,show,save}:{items:UserRow[];show:Show;save:(payload:unknown,override?:Area)=>Promise<boolean>}) {
 const {catalog,admin}=useStore()
 const [city,setCity]=useState('')
 const [sport,setSport]=useState('')
 const [status,setStatus]=useState('')
 function accountStatus(user:UserRow){return user.suspended?'Suspended':user.deactivated_at?'Deactivated':user.onboarded?'Active':'Onboarding'}
 const filtered=items.filter(user=>(!city||city===user.city_id)&&(!sport||user.sports.includes(sport))&&(!status||status===accountStatus(user)))
 function showProfile(user:UserRow) {
  show({title:user.name,body:<UserDetails id={user.id} canModerate={admin?.role!=='support'} onSave={save}/>})
 }
 function moderate(user:UserRow) {
  show({title:user.suspended?'Reactivate player?':'Suspend player?',body:<form className="form-stack" onSubmit={e=>{
   e.preventDefault();void save({id:user.id,suspended:!user.suspended,reason:read(e.currentTarget).reason})
  }}><p>{user.name}</p><label>Reason (optional)<textarea name="reason" maxLength={500}/></label><button className="btn btn-primary">Confirm</button></form>})
 }
 function roles(user:UserRow) {
  show({title:'Change staff role',body:<form className="form-stack" onSubmit={e=>{
   e.preventDefault();void save({action:'role',id:user.id,role:read(e.currentTarget).role},'settings')
  }}><label>Role<select name="role" defaultValue={user.role}>{['user','support','moderator','super_admin'].map(role=><option key={role}>{role}</option>)}</select></label><button className="btn btn-primary">Update role</button></form>})
 }
 return <><div className="surface venue-filter">
  <label>City<select aria-label="Filter users by city" value={city} onChange={e=>setCity(e.target.value)}><option value="">All cities</option>{catalog?.cities.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
  <label>Sport<select aria-label="Filter users by sport" value={sport} onChange={e=>setSport(e.target.value)}><option value="">All sports</option>{catalog?.sports.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
  <label>Account status<select aria-label="Filter users by status" value={status} onChange={e=>setStatus(e.target.value)}><option value="">All statuses</option>{['Active','Onboarding','Suspended','Deactivated'].map(item=><option key={item}>{item}</option>)}</select></label>
  <button className="btn btn-outline" onClick={()=>{setCity('');setSport('');setStatus('')}}>Clear filters</button>
 </div><div className="spaced"><Table headings={['Player','City','Joined','Matches hosted','Role','Status','Actions']} rows={filtered.map(user=>[
  user.id,<><strong>{user.name}</strong><small>{user.admin_username??user.email}</small></>,catalog?.cities.find(item=>item.id===user.city_id)?.name??'?',
  dateText(user.created_at),user.hosted,user.role,<span className={'badge '+(user.suspended?'danger':'good')}>{accountStatus(user)}</span>,
  <div className="button-row"><button className="btn btn-soft btn-small" onClick={()=>showProfile(user)}>View profile</button>
   {user.role==='user'&&admin?.role!=='support'&&<button className="text-link" onClick={()=>moderate(user)}>{user.suspended?'Reactivate':'Suspend'}</button>}
   {admin?.role==='super_admin'&&user.id!==admin.id&&!user.admin_username&&<button className="text-link" onClick={()=>roles(user)}>Change role</button>}
  </div>
 ])}/></div></>
}
function AdminVenues({items,show,save}:{items:Venue[];show:Show;save:Save}) {
 const {catalog}=useStore()
 const [grid,setGrid]=useState(true)
 function edit(venue?:Venue){
  show({title:venue?'Edit venue':'Add venue',body:<ListingForm label="Upload venue photo" submit="Save venue" onSave={(form,image)=>{
   const v=Object.fromEntries(form) as Record<string,string>
   return save({
    id:venue?.id??makeId(v.name),name:v.name,city_id:v.city_id,locality:v.locality,address:v.address,
    description:v.description,latitude:v.latitude?+v.latitude:null,longitude:v.longitude?+v.longitude:null,
    google_place_id:v.google_place_id.trim()||null,google_location_selected:v.google_location_source==='selected',google_location_cached:v.google_location_source==='cached',
    rate:v.rate===''?null:+v.rate,opening:v.opening||null,closing:v.closing||null,amenities:v.amenities,active:v.active==='on',
    sports:form.getAll('sports'),images:[...split(v.images),...(image?[image]:[])]
   })
  }}>
   <VenueLocationFields venue={venue} cities={catalog?.cities??[]}/>
   <label>Description<textarea name="description" defaultValue={venue?.description} maxLength={1400}/></label>
   <div className="form-grid">{textInput('Hourly rate (₹)','rate',venue?.rate==null?'':String(venue.rate),'number',false)}{textInput('Opening','opening',venue?.opening??'','time',false)}{textInput('Closing','closing',venue?.closing??'','time',false)}
   </div>
   {textInput('Amenities','amenities',venue?.amenities,'text',false)}{textInput('Image URLs, comma separated','images',venue?.images.join(', '),'text',false)}
   <fieldset><legend>Sports</legend>{catalog?.sports.map(item=><label className="check" key={item.id}><input type="checkbox" name="sports" value={item.id} defaultChecked={venue?.sports.includes(item.id)}/>{item.name}</label>)}</fieldset>
   {check('Active','active',venue?.active??true)}
  </ListingForm>})
 }
 return <><div className="results-bar"><div className="tabs"><button className={grid?'active':''} onClick={()=>setGrid(true)}>Grid</button><button className={!grid?'active':''} onClick={()=>setGrid(false)}>Table</button></div><button className="btn btn-primary" onClick={()=>edit()}><Plus size={18}/> Add Venue</button></div>
  {grid?items.length?<div className="card-grid">{items.map(v=><article className="listing-card" key={v.id}><div className="listing-photo"><img alt="" src={v.images[0]||'/media/football.webp'}/></div><div className="listing-body"><h3>{v.name}</h3><p>{v.locality}, {v.city_name}</p><p>{venueRate(v)} · {v.active?'Active':'Inactive'}</p><button className="btn btn-soft" onClick={()=>edit(v)}>Edit venue</button></div></article>)}</div>:<Empty title="No venues found"/>:<Table headings={['Venue','City','Rate','Status','Actions']} rows={items.map(v=>[v.id,v.name,v.city_name,venueRate(v),v.active?'Active':'Inactive',<button className="btn btn-soft btn-small" onClick={()=>edit(v)}>Edit</button>])}/>}</>
}
function AdminCategories({items,show,save}:{items:Sport[];show:Show;save:Save}) {
 function edit(item?:Sport){
  show({title:item?'Edit category':'Add category',body:<ListingForm label="Upload sport image" submit="Save category" onSave={(form,image)=>{
   const v=Object.fromEntries(form) as Record<string,string>
   return save({id:item?.id??makeId(v.name),name:v.name,icon:v.icon,image:image||v.image||'/media/football.webp',
    description:v.description,default_slots:+v.default_slots,levels:split(v.levels),active:v.active==='on'})
  }}>
   {textInput('Sport name','name',item?.name)}
   <label>Description<textarea name="description" defaultValue={item?.description} maxLength={1000}/></label>
   {textInput('Default total players','default_slots',String(item?.default_slots??10),'number')}
   {textInput('Skill levels, comma separated','levels',item?.levels.join(', ')??'Beginner, Intermediate, Advanced, Casual')}
   {textInput('Image URL','image',item?.image??'/media/football.webp','text',false)}
   <label>Icon<select name="icon" defaultValue={item?.icon??'activity'}>{['activity','goal','racket','bat','ball','volley','tennis','paddle','run'].map(icon=><option key={icon}>{icon}</option>)}</select></label>
   {check('Active','active',item?.active??true)}
  </ListingForm>})
 }
 return <><div className="results-bar"><strong>{items.length} categories</strong><button className="btn btn-primary" onClick={()=>edit()}><Plus size={18}/> Add Category</button></div><Table headings={['Sport','Default players','Skill levels','Status','Actions']} rows={items.map(item=>[item.id,item.name,item.default_slots,item.levels.join(', '),item.active?'Active':'Inactive',<button className="btn btn-soft btn-small" onClick={()=>edit(item)}>Edit</button>])}/></>
}
function AdminPools({items,show,save}:{items:Pool[];show:Show;save:Save}) {
 const {catalog}=useStore()
 function edit(p?:Pool){
  show({title:p?'Edit pool':'Add pool',body:<form className="form-stack" onSubmit={e=>{
   e.preventDefault();const v=read(e.currentTarget);void save({action:'save',id:p?.id??makeId(v.name),name:v.name,sport_id:v.sport_id,venue_id:v.venue_id,starts_at:new Date(v.date+'T'+v.time+':00+05:30').toISOString(),skill:v.skill,capacity:+v.capacity,active:v.active==='on'})
  }}>{textInput('Pool name','name',p?.name)}<label>Sport<select name="sport_id" defaultValue={p?.sport_id} required>{catalog?.sports.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label>Venue<select name="venue_id" defaultValue={p?.venue_id} required>{catalog?.venues.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
  <div className="form-grid">{textInput('Date','date',p?dayKey(p.starts_at):'','date')}{textInput('Start time (IST)','time',p?timeKey(p.starts_at):'','time')}{textInput('Capacity','capacity',String(p?.capacity??6),'number')}</div>{textInput('Skill level','skill',p?.skill??'Beginner')}{check('Active','active',p?.active??true)}<button className="btn btn-primary">Save pool</button></form>})
 }
 function manage(p:Pool){
  const matches=catalog?.matches.filter(m=>m.city_id===p.city_id&&m.sport_id===p.sport_id&&m.status==='approved'&&+new Date(m.starts_at)>Date.now())??[]
  const destinations=items.filter(item=>item.id!==p.id&&item.city_id===p.city_id&&item.sport_id===p.sport_id&&item.active&&!item.assigned_match&&item.filled<item.capacity&&+new Date(item.starts_at)>Date.now())
  show({title:p.name,body:<div className="stack"><h3>Pool members</h3>{p.members?.length?p.members.map(member=><div className="person-row" key={member.id}><div><strong>{member.name}</strong><small>{member.availability.join(', ')||'Any time'}</small></div><button className="text-link" onClick={()=>void save({action:'remove',id:p.id,player:member.id})}>Remove</button></div>):<p>No members yet.</p>}
   {destinations.length>0&&Boolean(p.members?.length)&&<form className="form-stack" onSubmit={e=>{e.preventDefault();void save({action:'move',id:p.id,...read(e.currentTarget)})}}><h3>Move a player</h3><label>Player<select name="player" required>{p.members?.map(member=><option value={member.id} key={member.id}>{member.name}</option>)}</select></label><label>Destination pool<select name="destination" required>{destinations.map(item=><option value={item.id} key={item.id}>{item.name}</option>)}</select></label><button className="btn btn-soft">Move player</button></form>}
   {matches.length?<form className="form-stack" onSubmit={e=>{e.preventDefault();void save({action:'assign',id:p.id,match_id:read(e.currentTarget).match_id})}}><label>Assign an approved match<select name="match_id" defaultValue={p.assigned_match??''} required><option value="">Select match</option>{matches.map(m=><option key={m.id} value={m.id}>{m.title} · {dateText(m.starts_at)}</option>)}</select></label><button className="btn btn-primary">Assign and notify members</button></form>:<p>No upcoming approved matches in this city for {p.sport_name}.</p>}</div>})
 }
 return <><div className="results-bar"><strong>{items.length} pools</strong><button className="btn btn-primary" onClick={()=>edit()}><Plus size={18}/> Add Pool</button></div>{items.length?<div className="card-grid">{items.map(p=><article className="surface stack" key={p.id}><span className="tag">{p.sport_name}</span><h3>{p.name}</h3><p>{p.venue_name} · {dateText(p.starts_at)}</p><p>{p.filled}/{p.capacity} members · {p.skill}</p><div className="button-row"><button className="btn btn-primary btn-small" onClick={()=>manage(p)}>Manage group</button><button className="btn btn-soft btn-small" onClick={()=>edit(p)}>Edit</button></div></article>)}</div>:<Empty title="No pools found"/>}</>
}
function AdminAnnouncements({items,save,show}:{items:Broadcast[];save:Save;show:Show}) {
 const {catalog}=useStore()
 const [title,setTitle]=useState('')
 const [body,setBody]=useState('')
 function edit(item:Broadcast) {
  show({title:'Edit announcement',body:<form className="form-stack" onSubmit={e=>{
   e.preventDefault();const form=read(e.currentTarget)
   void save({id:item.id,title:form.title,body:form.body,city_id:form.city_id||null,audience:form.audience,published:form.published==='on'})
  }}><label>Title<input name="title" defaultValue={item.title} required minLength={3} maxLength={100}/></label><label>Message<textarea name="body" defaultValue={item.body} required minLength={5} maxLength={1600}/></label><label>City<select name="city_id" defaultValue={item.city_id??''}><option value="">All cities</option>{catalog?.cities.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Audience<select name="audience" defaultValue={item.audience}><option value="all">All players</option><option value="newcomers">Newcomers</option><option value="hosts">Hosts</option></select></label>{check('Published','published',item.published)}<button className="btn btn-primary">Save changes</button></form>})
 }
 return <><div className="two-grid"><form className="surface form-stack" onSubmit={async e=>{
  e.preventDefault();const v=read(e.currentTarget);if(await save({title,body,city_id:v.city_id||null,audience:v.audience,published:v.published==='on'})){setTitle('');setBody('')}
 }}><h2>Compose Broadcast</h2><label>Title<input value={title} onChange={e=>setTitle(e.target.value)} required minLength={3} maxLength={100}/></label><label>Message<textarea value={body} onChange={e=>setBody(e.target.value)} required minLength={5} maxLength={1600}/></label><label>City<select name="city_id"><option value="">All cities</option>{catalog?.cities.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Audience<select name="audience"><option value="all">All players</option><option value="newcomers">Newcomers</option><option value="hosts">Hosts</option></select></label>{check('Publish immediately','published')}<button className="btn btn-primary">Save announcement</button></form><section className="surface stack"><h2>Notification Preview</h2><div className="notice-preview"><strong>{title||'Announcement title'}</strong><p>{body||'Your message preview appears here.'}</p></div></section></div><section className="spaced"><h2>Broadcast History</h2><Table headings={['Title','Audience','City','Status','Created','Actions']} rows={items.map(a=>[a.id,a.title,a.audience,a.city_id??'All cities',a.published?'Published':'Draft',dateText(a.created_at),<button className="btn btn-soft btn-small" onClick={()=>edit(a)}>Edit</button>])}/></section></>
}
function AdminSettings({config,query,show,save}:{config:{items:City[];config:{key:string;value:string}[]};query:string;show:Show;save:Save}) {
 const {appEmail}=useStore()
 function edit(city?:City){
  show({title:city?'Edit city':'Add city',body:<form className="form-stack" onSubmit={e=>{e.preventDefault();const v=read(e.currentTarget);void save({action:'city',id:city?.id??makeId(v.name),name:v.name,localities:split(v.localities),active:v.active==='on'})}}>{textInput('City name','name',city?.name)}{textInput('Localities, comma separated','localities',city?.localities.join(', '),'text',false)}{check('Active','active',city?.active??true)}<button className="btn btn-primary">Save city</button></form>})
 }
 return <div className="stack"><section className="surface stack"><h2>Appearance</h2><ThemeToggle label="Admin settings theme"/></section>{appEmail&&<AdminTestEmail/>}<section className="surface stack"><h2>Role Permission Matrix</h2><Table headings={['Role','Access']} rows={[
  ['super','Super Admin','All admin sections and role management'],['mod','Moderator','Dashboard, Users, Matches, Newcomer Pools, Reports and Analytics'],['support','Support','Dashboard, read-only Users and Reports'],['player','User','Player website and their own account data']
 ]}/></section><section className="surface stack"><div className="results-bar"><h2>Supported Cities</h2><button className="btn btn-primary" onClick={()=>edit()}><Plus size={18}/> Add City</button></div><Table headings={['City','Localities','Status','Actions']} rows={config.items.filter(c=>c.name.toLowerCase().includes(query.toLowerCase())).map(c=>[c.id,c.name,c.localities.join(', '),c.active?'Active':'Inactive',<button className="btn btn-soft btn-small" onClick={()=>edit(c)}>Edit</button>])}/></section><form className="surface form-stack" onSubmit={e=>{e.preventDefault();void save({action:'support',email:read(e.currentTarget).email})}}><h2>Support Contact</h2>{textInput('Support email','email',config.config.find(p=>p.key==='support_email')?.value,'email')}<button className="btn btn-primary">Save contact</button></form></div>
}

function AdminTestEmail() {
 const statuses={pending:'Queued',sending:'Sending',sent:'Accepted by the SMTP relay',failed:'Delivery failed',uncertain:'Delivery could not be confirmed',skipped:'Skipped'}
 const path='/admin/settings/test-email'
 const {data,error,reload}=useData<{enabled:boolean;latest:{status:keyof typeof statuses;created_at:string}|null}>(path)
 const [working,setWorking]=useState(false)
 const [sendError,setSendError]=useState('')
 const status=data?.latest?.status
 const active=status==='pending'||status==='sending'
 useEffect(()=>{
  if(!active)return
  const timer=window.setInterval(reload,3000)
  return ()=>window.clearInterval(timer)
 },[active,reload])
 async function send(){
  setWorking(true);setSendError('')
  try{await api(path,'POST',{});reload()}
  catch(error){setSendError((error as Error).message)}
  finally{setWorking(false)}
 }
 return <section className="surface stack"><h2>Email delivery</h2>
  {data?.enabled?<><p>Send a test email to the address on your administrator account.</p><div className="button-row">
   <button className="btn btn-outline" disabled={working||active} onClick={()=>void send()}>Send test email</button>
   {status&&<span role="status">{statuses[status]}</span>}
  </div></>:data&&<p>Application email is unavailable on this server.</p>}
  <ErrorBox message={sendError||error}/>
 </section>
}

