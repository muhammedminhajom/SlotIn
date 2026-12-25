import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Eye, EyeOff, LockKeyhole, MapPin, Users } from 'lucide-react'
import { api, ApiError, useData, useStore } from './state'
import { availability, dateText, reportCategories, type Match, type Preference, type Profile, type Venue } from './model'
import { Avatar, Brand, Empty, ErrorBox, Header, MatchCard, Modal, SectionHead, Skeleton, SportIcon, Stepper, VenueCard, readPicture, useAction } from './ui'

function values(form:HTMLFormElement) {
 return Object.fromEntries(new FormData(form))
}
export function AuthPage({kind,admin=false}:{kind:'login'|'register'|'forgot'|'verify'|'reset';admin?:boolean}) {
 const {catalog,demo,google,refreshSession}=useStore()
 const [params]=useSearchParams()
 const navigate=useNavigate()
 const [eye,setEye]=useState(false)
 const [error,setError]=useState('')
 const [message,setMessage]=useState('')
 const [demoLink,setDemoLink]=useState('')
 const [busy,setBusy]=useState(false)
 const submission=useRef(false)
 const code=params.get('token')
 const googleResult=params.get('google')
 const oauthMessage:Record<string,string>={
  interrupted:'Google sign-in was interrupted. Try again.',unverified:'Google did not verify this email address.',
  unavailable:'Google sign-in is temporarily unavailable.',account_exists:'Sign in with your SlotIn password, then connect Google in Settings.',
  link_email:'Select the Google account that uses your SlotIn email.'
 }
 const next=params.get('next')
 const title=kind==='login'?(admin?'Welcome back':'Welcome back to SlotIn'):kind==='register'?'Create your account':kind==='verify'?'Verify your email':kind==='reset'?'Choose a new password':'Reset your password'
 async function demoLogin() {
  if(submission.current)return
  submission.current=true;setBusy(true);setError('')
  try {
   const {destination}=await api<{destination:string}>('/auth/demo','POST',{admin})
   await refreshSession(admin)
   navigate(destination,{replace:true})
  } catch(cause) {setError((cause as Error).message)}
  finally{submission.current=false;setBusy(false)}
 }
 async function submit(event:FormEvent<HTMLFormElement>) {
  event.preventDefault()
  if(submission.current)return
  submission.current=true
  const form=values(event.currentTarget)
  setError('');setMessage('');setBusy(true)
  try {
   if(kind==='login'){
    const {destination}=await api<{destination:string}>('/auth/login','POST',{email:form.email,password:form.password,remember:form.remember==='on',admin})
    await refreshSession(admin)
    const safe=next?.startsWith('/')&&!next.startsWith('//')&&!next.startsWith('/admin')&&!next.includes('\\')
    navigate(!admin&&safe&&destination!=='/onboarding'?next!:destination,{replace:true})
   }else if(kind==='register'){
    if(form.confirm!==form.password)throw new Error('Passwords must match.')
    const result=await api<{signedIn:boolean}>('/auth/register','POST',{email:form.email,password:form.password,name:form.name,city_id:form.city_id,phone:form.phone,terms:form.terms==='on'})
    if(result.signedIn){await refreshSession();navigate('/onboarding',{replace:true})}
    else setMessage('Check your inbox for a verification link.')
   }else if((kind==='verify'||kind==='reset')&&code){
    if(kind==='reset'&&form.confirm!==form.password)throw new Error('Passwords must match.')
    await api('/auth/redeem','POST',{token:code,purpose:kind,password:form.password})
    setMessage(kind==='verify'?'Email verified. You can sign in.':'Password updated. You can sign in.')
   }else{
    const result=await api<{demoLink?:string}>('/auth/forgot','POST',{email:form.email,purpose:kind==='verify'?'verify':'reset'})
    setDemoLink(result.demoLink??'')
    setMessage('If your account is eligible, check your inbox for a link.')
   }
  }catch(error){
   if(error instanceof ApiError&&error.code==='account_restricted')navigate('/account-restricted',{replace:true})
   else setError((error as Error).message)
  }finally{submission.current=false;setBusy(false)}
 }
 const needsEmail=kind==='login'||kind==='register'||kind==='forgot'||kind==='verify'&&!code
 const needsPassword=kind==='login'||kind==='register'||kind==='reset'&&Boolean(code)
 return <div className={'wrap page auth-page '+(admin?'admin-auth':'')}><div className="auth-shell">
  <section className="auth-form"><Brand admin={admin}/><div><h1>{title}</h1><p>{admin?'Sign in to manage matches, newcomer pools and venues.':kind==='login'?'Pick up where you left off.':kind==='register'?'Find a game and meet the people you’ll play with.':'Use your account email or the link you received.'}</p></div>
   <form className="form-stack" onSubmit={submit}>
    {kind==='register'&&<label>Full name<input name="name" autoComplete="name" required minLength={2} maxLength={80}/></label>}
    {needsEmail&&<label>{admin?'Work email':'Email'}<input name="email" type="email" autoComplete="email" required/></label>}
    {kind==='register'&&<><label>Phone (optional)<input name="phone" type="tel" autoComplete="tel" maxLength={20}/></label><label>City<select aria-label="City" name="city_id" defaultValue="" required><option value="" disabled>Select city</option>{catalog?.cities.map(city=><option key={city.id} value={city.id}>{city.name}</option>)}</select></label></>}
    {needsPassword&&<label>Password<div className="input-with-button"><input aria-label="Password" required minLength={kind==='login'?undefined:10} maxLength={128} name="password" type={eye?'text':'password'} autoComplete={kind==='login'?'current-password':'new-password'}/><button type="button" className="icon-button" aria-label={eye?'Hide password':'Show password'} onClick={()=>setEye(!eye)}>{eye?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></label>}
    {(kind==='register'||kind==='reset'&&code)&&<label>Confirm password<input name="confirm" required minLength={10} maxLength={128} type={eye?'text':'password'} autoComplete="new-password"/></label>}
    {kind==='login'&&<div className="auth-options"><label className="check"><input name="remember" type="checkbox"/>Remember me</label><Link className="text-link" to="/forgot-password">Forgot password?</Link></div>}
    {kind==='register'&&<label className="check"><input name="terms" type="checkbox" required/><span>I agree to the <Link to="/terms">Terms</Link> and <Link to="/privacy-policy">Privacy Policy</Link>.</span></label>}
    <ErrorBox message={error||(googleResult?oauthMessage[googleResult]:undefined)||(params.has('expired')?'Your session expired. Sign in again to continue.':undefined)}/>{message&&<p className="success">{message}</p>}
    {demoLink&&<Link className="text-link" to={demoLink}>Open local demo reset link <ArrowRight size={14}/></Link>}
    {kind==='reset'&&!code?<Link to="/forgot-password" className="btn btn-outline">Request a reset link</Link>:<button disabled={busy} className="btn btn-primary">{busy?'Please wait…':kind==='login'?(admin?'Sign in to Console':'Log in'):kind==='register'?'Create account':kind==='verify'&&code?'Verify email':kind==='reset'?'Save new password':'Send email'} <ArrowRight size={17}/></button>}
   </form>
   {demo&&kind==='login'&&<button className="btn btn-soft" type="button" disabled={busy} onClick={()=>void demoLogin()}>Sign in as demo {admin?'admin':'player'}</button>}
   {google&&!admin&&kind==='login'&&<div className="stack"><a className="btn btn-outline" href="/api/auth/google">Continue with Google</a><small>New accounts are subject to the <Link className="text-link" to="/terms">Terms of Use</Link> and <Link className="text-link" to="/privacy-policy">Privacy Policy</Link>.</small></div>}
   {kind==='login'&&!admin?<div className="auth-options"><Link className="text-link" to="/register">Create an account</Link><Link className="text-link" to="/verify-email">Resend verification</Link></div>:<Link className="text-link" to={admin?'/':'/login'}><ArrowLeft size={16}/> {admin?'Back to SlotIn':'Back to login'}</Link>}
  </section><aside className="auth-picture"><img src="/media/newcomers.webp" alt="Players gathering at a local sports ground"/><div><MapPin size={18}/><h2>{admin?'SlotIn Operations':'Find Your Game. Meet Your Team.'}</h2></div></aside>
 </div></div>
}

type Preferences={name:string;full_name?:string|null;preferred_localities?:string[];city_id:string;locality:string;bio:string;avatar:string|null;newcomer:boolean;public_profile:boolean;availability:string[];sports:Preference[];onboarded:boolean;notifications:boolean}
function ProfileForm({profile,wizard}:{profile:Profile;wizard:boolean}) {
 const {catalog,notify,refreshSession,refresh}=useStore()
 const [step,setStep]=useState(1)
 const [error,setError]=useState('')
 const [busy,setBusy]=useState(false)
 const [form,setForm]=useState<Preferences>({...profile,city_id:profile.city_id??'',availability:profile.availability??[],notifications:profile.notifications??true})
 const navigate=useNavigate()
 function set<K extends keyof Preferences>(key:K,value:Preferences[K]){setForm(previous=>({...previous,[key]:value}))}
 function toggleSport(id:string) {
  const sport=catalog?.sports.find(sport=>sport.id===id)
  if(!sport)return
  set('sports',form.sports.some(item=>item.sport_id===id)?form.sports.filter(item=>item.sport_id!==id):[...form.sports,{sport_id:id,level:sport.levels[0]}])
 }
 async function submit(event:FormEvent<HTMLFormElement>) {
  event.preventDefault();setError('')
  if(wizard&&step===2&&!form.sports.length){setError('Select at least one favourite sport.');return}
  if(wizard&&step<6){setStep(step+1);return}
  setBusy(true)
  try{
   await api('/profile','PUT',{...form,onboarded:true})
   await refreshSession();await refresh();notify(wizard?'Your profile is ready':'Profile saved');navigate(wizard?'/home':'/profile')
  }catch(cause){setError((cause as Error).message)}finally{setBusy(false)}
 }
 const show=(n:number)=>!wizard||step===n
 const names=['Choose your location','Pick your favourite sports','Set your skill levels','When do you play?','Are you new to this city?','Complete your profile']
 const localities=catalog?.cities.find(city=>city.id===form.city_id)?.localities??[]
 function locate() {
  if(!navigator.geolocation){setError('Location is unavailable. Choose your city manually.');return}
  const points:[string,number,number][]=[['tvm',8.52,76.94],['kochi',9.97,76.28],['kozhikode',11.26,75.78],['thrissur',10.52,76.21],['kollam',8.89,76.61]]
  navigator.geolocation.getCurrentPosition(({coords})=>{
   const distance=(point:[string,number,number])=>Math.hypot(coords.latitude-point[1],coords.longitude-point[2])
   const nearest=points.filter(point=>catalog?.cities.some(city=>city.id===point[0])).sort((a,b)=>distance(a)-distance(b))[0]
   if(!nearest||distance(nearest)>.55){setError('No supported city is nearby. Choose a city manually.');return}
   setForm(previous=>({...previous,city_id:nearest[0],locality:'',preferred_localities:[]}));setError('')
  },()=>setError('Location access was unavailable. Choose a city manually.'),{timeout:7000})
 }
 return <div className="wrap page narrow"><Header title={wizard?names[step-1]:'Edit Profile'} description={wizard?'Step '+step+' of 6':undefined}/>
  <form className="surface form-stack" onSubmit={submit}>
   {wizard&&<Stepper current={step} total={6}/>}
   {show(1)&&<div className="form-stack"><label>City<select required value={form.city_id} onChange={e=>setForm({...form,city_id:e.target.value,locality:'',preferred_localities:[]})}><option value="">Select city</option>{catalog?.cities.map(city=><option key={city.id} value={city.id}>{city.name}</option>)}</select></label>
    <label>Preferred locality<select aria-label="Preferred locality" value={form.locality} onChange={e=>set('locality',e.target.value)}><option value="">Any locality</option>{localities.map(item=><option key={item}>{item}</option>)}</select></label>
    {localities.length>0&&<fieldset><legend>Other preferred localities</legend><div className="chips">{localities.filter(item=>item!==form.locality).map(item=><label key={item} className="check tag"><input type="checkbox" checked={form.preferred_localities?.includes(item)??false} onChange={e=>set('preferred_localities',e.target.checked?[...(form.preferred_localities??[]),item]:(form.preferred_localities??[]).filter(value=>value!==item))}/>{item}</label>)}</div></fieldset>}
    <button type="button" className="btn btn-outline" onClick={locate}><MapPin size={16}/> Suggest a city from my location</button></div>}
   {show(2)&&<div className="sport-options">{catalog?.sports.map((sport,index)=><button type="button" className={'sport-tile color-'+index} key={sport.id} aria-pressed={form.sports.some(item=>item.sport_id===sport.id)} onClick={()=>toggleSport(sport.id)}><span><SportIcon sport={sport}/></span><strong>{sport.name}</strong></button>)}</div>}
   {show(2)&&catalog&&form.sports.filter(item=>!catalog.sports.some(sport=>sport.id===item.sport_id)).map(item=><div className="person-row" key={item.sport_id}>
    <span>{item.name??item.sport_id} is currently unavailable</span><button type="button" className="text-link" onClick={()=>set('sports',form.sports.filter(sport=>sport.sport_id!==item.sport_id))}>Remove</button>
   </div>)}
   {show(3)&&<div className="form-grid">{form.sports.map(item=><label key={item.sport_id}>{catalog?.sports.find(sport=>sport.id===item.sport_id)?.name}<select aria-label={catalog?.sports.find(sport=>sport.id===item.sport_id)?.name} value={item.level} onChange={e=>set('sports',form.sports.map(sport=>sport.sport_id===item.sport_id?{...sport,level:e.target.value}:sport))}>{catalog?.sports.find(sport=>sport.id===item.sport_id)?.levels.map(level=><option key={level}>{level}</option>)}</select></label>)}</div>}
   {show(4)&&<fieldset><legend>Playing preferences</legend><div className="chips">{availability.map(value=><label className="check tag" key={value}><input type="checkbox" checked={form.availability.includes(value)} onChange={e=>set('availability',e.target.checked?[...form.availability,value]:form.availability.filter(item=>item!==value))}/>{value}</label>)}</div></fieldset>}
   {show(5)&&<fieldset><legend>Newcomer status</legend><label className="check"><input type="radio" checked={form.newcomer} onChange={()=>set('newcomer',true)}/>Yes, help me find people to play with.</label><label className="check"><input type="radio" checked={!form.newcomer} onChange={()=>set('newcomer',false)}/>No, I already know the city.</label></fieldset>}
   {show(6)&&<div className="form-stack"><Avatar name={form.name} src={form.avatar} size="large"/><label>Profile picture<input type="file" accept="image/png,image/jpeg,image/webp" onChange={async e=>{try{set('avatar',await readPicture(e.target.files?.[0]));setError('')}catch(cause){setError((cause as Error).message)}}}/></label>{form.avatar&&<button type="button" className="text-link" onClick={()=>set('avatar',null)}>Remove picture</button>}
    <label>Full name<input value={form.full_name??''} minLength={2} maxLength={80} onChange={e=>set('full_name',e.target.value||null)}/></label>
    <label>Display name<input required value={form.name} minLength={2} maxLength={80} onChange={e=>set('name',e.target.value)}/></label><label>Short bio<textarea rows={3} maxLength={400} value={form.bio} onChange={e=>set('bio',e.target.value)}/></label>
    <label className="check"><input type="checkbox" checked={form.public_profile} onChange={e=>set('public_profile',e.target.checked)}/>Show my display name and avatar to other players</label></div>}
   <ErrorBox message={error}/><div className="button-row">{wizard&&step>1&&<button type="button" className="btn btn-outline" onClick={()=>{setStep(step-1);setError('')}}><ArrowLeft size={17}/> Back</button>}<button className="btn btn-primary" disabled={busy}>{wizard&&step<6?'Continue':wizard?'Finish profile':'Save changes'} <ArrowRight size={17}/></button></div>
  </form></div>
}
export function ProfileEdit({wizard=false}:{wizard?:boolean}) {
 const {data,error,reload}=useData<Profile>('/profile')
 return data?<ProfileForm key={String(wizard)} wizard={wizard} profile={data}/>:<div className="wrap page"><ErrorBox message={error} retry={reload}/>{!error&&<Skeleton/>}</div>
}

export function ProfilePage() {
 const {data:p,error,reload}=useData<Profile>('/profile')
 const {catalog}=useStore()
 if(!p)return <div className="wrap page"><ErrorBox message={error} retry={reload}/>{!error&&<Skeleton/>}</div>
 return <div className="wrap page"><Header title="My Profile" action={<Link className="btn btn-primary" to="/profile/edit">Edit profile</Link>}/>
  <div className="surface profile-banner"><Avatar name={p.name} src={p.avatar} size="large"/><div><h2>{p.name}</h2><p><MapPin size={15}/> {catalog?.cities.find(city=>city.id===p.city_id)?.name??'Kerala'}</p>{p.bio&&<p>{p.bio}</p>}<small>Joined {dateText(p.created_at)}</small></div><div className="profile-stats"><span><strong>{p.joined}</strong> Joined</span><span><strong>{p.played}</strong> Completed</span><span><strong>{p.hosted}</strong> Hosted</span></div></div>
  <div className="two-grid profile-sections"><section className="surface"><SectionHead title="My Sports" link="/profile/edit" label="Edit"/><div className="chips">{p.sports.map(sport=><span className="tag" key={sport.sport_id}>{catalog?.sports.find(s=>s.id===sport.sport_id)?.name} · {sport.level}</span>)}</div><h3>Playing preferences</h3><p>{p.availability?.join(' · ')||'Any time'}</p>{p.favourite_sport&&<p>Favourite sport · {p.favourite_sport}</p>}</section>
   <section className="surface profile-links">{[['Saved matches and venues','/saved'],['Match history','/my-matches?tab=completed'],['Notification and privacy settings','/settings'],['Help and support','/support'],['My reports','/my-reports']].map(([label,path])=><Link key={path} to={path}>{label}<ArrowRight size={17}/></Link>)}</section></div>
 </div>
}
export function SavedPage() {
 const {personal}=useStore()
 const {act}=useAction()
 const {data,error,reload}=useData<{matches:Match[];venues:Venue[]}>('/saved-list')
 const hiddenMatches=personal?.saved.filter(item=>data&&!data.matches.some(match=>match.id===item.id))??[]
 const hiddenVenues=personal?.favourites.filter(item=>data&&!data.venues.some(venue=>venue.id===item.id))??[]
 function unavailable(items:{id:string}[],kind:'match'|'venue') {
  return items.length>0&&<div className="stack spaced">{items.map(item=><div className="surface person-row" key={item.id}>
   <span>Saved {kind} unavailable</span><button className="text-link" onClick={()=>void act('/favourites/'+kind+'/'+item.id,{saved:false},'Removed from saved')}>Remove</button>
  </div>)}</div>
 }
 return <div className="wrap page"><Header title="Saved Matches and Venues"/><ErrorBox message={error} retry={reload}/>
  {!data?!error&&<Skeleton/>:<>
   <section className="feed-section"><SectionHead title="Saved Matches" link="/explore" label="Explore"/>
    {data.matches.length?<div className="card-grid">{data.matches.map(item=><MatchCard key={item.id} match={item}/>)}</div>:!hiddenMatches.length&&<Empty title="No saved matches"/>}
    {unavailable(hiddenMatches,'match')}
   </section>
   <section className="feed-section"><SectionHead title="Favourite Venues" link="/venues" label="Explore venues"/>
    {data.venues.length?<div className="card-grid">{data.venues.map(item=><VenueCard key={item.id} venue={item}/>)}</div>:!hiddenVenues.length&&<Empty title="No favourite venues"/>}
    {unavailable(hiddenVenues,'venue')}
   </section>
  </>}
 </div>
}
export function Settings() {
 const {data:p,reload,error}=useData<Profile>('/profile')
 const {refreshSession,notify,google}=useStore()
 const [params]=useSearchParams()
 const [remove,setRemove]=useState(false)
 const {act}=useAction()
 const navigate=useNavigate()
 async function logout(){await api('/auth/logout','POST',{});await refreshSession();navigate('/')}
 async function changePreference(key:'notifications'|'public_profile',value:boolean){
  if(!p)return
  if(await act('/profile',{...p,availability:p.availability??[],notifications:p.notifications??true,[key]:value},'Preference saved','PUT')){reload();await refreshSession()}
 }
 return <div className="wrap page narrow"><Header title="Settings"/><ErrorBox message={error} retry={reload}/>
  {p&&<section className="surface form-stack"><h2>Notifications and privacy</h2><label className="check"><input type="checkbox" checked={p.notifications??true} onChange={e=>void changePreference('notifications',e.target.checked)}/>Receive in-app notifications</label><label className="check"><input type="checkbox" checked={p.public_profile} onChange={e=>void changePreference('public_profile',e.target.checked)}/>Show my display name and photo to other players</label><h3>Blocked players</h3>{p.blocks.length?p.blocks.map(item=><div className="button-row" key={item.blocked_id}><span>{item.name}</span><button className="btn btn-soft" onClick={async()=>{if(await act('/blocks/'+item.blocked_id,{block:false},'Player unblocked'))reload()}}>Unblock</button></div>):<p>No blocked players.</p>}</section>}
  {google&&<section className="surface stack spaced"><h2>Google sign-in</h2>{params.get('google')==='linked'?<p className="success">Google is connected.</p>:params.has('google')?<ErrorBox message="Google could not be linked. Choose the Google account with your SlotIn email."/>:null}<a className="btn btn-outline" href="/api/auth/google?link=1">Connect Google</a></section>}
  {p?.has_password===false?<section className="surface stack spaced"><h2>Set a password</h2><p>Use an email reset link to set a password for your account.</p><Link className="btn btn-outline" to="/forgot-password">Request a password link</Link></section>:<form className="surface form-stack spaced" onSubmit={async e=>{e.preventDefault();const data=values(e.currentTarget);if(data.password!==data.confirm){notify('Passwords must match.');return}if(await act('/profile/password',data,'Password changed')){await refreshSession();navigate('/login')}}}><h2>Change Password</h2><label>Current password<input type="password" name="current" required autoComplete="current-password"/></label><label>New password<input type="password" name="password" required minLength={10} maxLength={128} autoComplete="new-password"/></label><label>Confirm new password<input type="password" name="confirm" required minLength={10} maxLength={128} autoComplete="new-password"/></label><button className="btn btn-primary">Change password</button></form>}
  <div className="surface button-row spaced"><button className="btn btn-outline" onClick={()=>void logout().catch(error=>notify(error.message))}>Log out</button><button className="btn btn-danger" disabled={p?.has_password===false} onClick={()=>setRemove(true)}>Delete account</button></div>
  {remove&&<Modal title="Delete your account?" onClose={()=>setRemove(false)}><form className="form-stack" onSubmit={async e=>{e.preventDefault();if(await act('/profile',values(e.currentTarget),'Account deleted','DELETE')){await refreshSession();navigate('/')}}}><p>Your profile, preferences and access to match chat will be removed. Upcoming matches you host will be cancelled.</p><label>Confirm your password<input type="password" name="password" required autoComplete="current-password"/></label><button className="btn btn-danger">Permanently delete account</button></form></Modal>}
 </div>
}

export function Notifications() {
 const {personal}=useStore()
 const {act}=useAction()
 const [confirm,setConfirm]=useState(false)
 return <div className="wrap page narrow"><Header title="Notifications" action={<Link className="btn btn-outline" to="/settings">Preferences</Link>}/><div className="results-bar"><strong>{personal?.unread??0} unread</strong><button className="text-link" onClick={()=>void act('/notifications/read',{},'Notifications marked read')}>Mark all as read</button>{personal?.notifications.length?<button className="text-link" onClick={()=>setConfirm(true)}>Clear notifications</button>:null}</div>{personal?.notifications.length?<div className="stack">{personal.notifications.map(n=><article className={'surface notification '+(!n.read_at?'unread':'')} key={n.id}><div><Link to={n.href} onClick={()=>{if(!n.read_at)void act('/notifications/read',{id:n.id},'')}}><h3>{n.title}</h3></Link><p>{n.body}</p><small>{dateText(n.created_at)}</small></div>{!n.read_at&&<button className="btn btn-soft btn-small" onClick={()=>void act('/notifications/read',{id:n.id},'')}>Mark read</button>}</article>)}</div>:<Empty title="You’re all caught up"/>}{confirm&&<Modal title="Clear all notifications?" onClose={()=>setConfirm(false)}><p>This removes all notifications from your inbox.</p><button className="btn btn-danger spaced" onClick={async()=>{if(await act('/notifications',undefined,'Notifications cleared','DELETE'))setConfirm(false)}}>Clear notifications</button></Modal>}</div>
}
type Report={id:string;category:string;description:string;target?:string;status:string;note:string;created_at:string}
export function Reports() {
 const {data,error,reload}=useData<Report[]>('/reports')
 const [params]=useSearchParams()
 const [formError,setFormError]=useState('')
 const [busy,setBusy]=useState(false)
 const {notify}=useStore()
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();setFormError('');setBusy(true)
  const form=event.currentTarget
  const input=values(form)
  try {
   const evidence=await readPicture(input.evidence instanceof File&&input.evidence.size?input.evidence:undefined)
   await api('/reports','POST',{category:input.category,description:input.description,target:params.get('target')?.slice(0,240),evidence})
   notify('Report sent to moderation');form.reset();reload()
  }catch(error){setFormError((error as Error).message)}finally{setBusy(false)}
 }
 return <div className="wrap page narrow"><Header title="My Reports" description="Send a private report to the moderation team and track its status."/>
  <form className="surface form-stack" onSubmit={submit}><h2>Submit a report</h2><label>Category<select name="category" required>{reportCategories.map(item=><option key={item}>{item}</option>)}</select></label><label>Description<textarea name="description" required minLength={10} maxLength={2000} rows={4}/></label><label>Supporting screenshot (optional)<input type="file" name="evidence" accept="image/png,image/jpeg,image/webp"/></label><ErrorBox message={formError}/><button disabled={busy} className="btn btn-primary">Submit report</button></form>
  <section className="feed-section"><SectionHead title="Report history"/><ErrorBox message={error} retry={reload}/>{data?.length?<div className="stack">{data.map(item=><article className="surface" key={item.id}><div className="section-head"><h3>{item.category}</h3><span className="badge neutral">{item.status}</span></div><p>{item.description}</p>{item.note&&<p>{item.note}</p>}<small>{dateText(item.created_at)}</small></article>)}</div>:<Empty title="No reports submitted"/>}</section>
 </div>
}



export function AccountRestricted() {
 return <div className="wrap page narrow"><Header title="Account restricted"/>
  <section className="surface stack"><p>Your account cannot host or join matches while it is suspended.</p>
   <div className="button-row"><Link className="btn btn-primary" to="/contact">Contact support</Link><Link className="btn btn-outline" to="/explore">Browse public matches</Link></div>
  </section>
 </div>
}
