import { useState, type FormEvent } from 'react'
import { Link, NavLink, Outlet, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, Bell, CalendarDays, CalendarCheck, ChevronDown, CircleHelp, Compass, Footprints, Handshake, Home, List, LocateFixed, MapPin, Menu, Plus, Search, ShieldCheck, SlidersHorizontal, Sparkles, Telescope, UserRound, Users, X } from 'lucide-react'
import { api, useData, useStore } from './state'
import { belongs, isUpcoming, levels, slots, today, type Match, type Pool, type Profile } from './model'
import { Avatar, Brand, Directions, Empty, ErrorBox, Header, MatchCard, SectionHead, Skeleton, SportIcon, VenueCard, useAction } from './ui'

export function Layout() {
 const {user,personal,demo}=useStore()
 const [menu,setMenu]=useState(false)
 const [notices,setNotices]=useState(false)
 const {act}=useAction()
 const count=personal?.unread??0
 const home=user?'/home':'/'
 const nav=[['Home',home],['Explore Matches','/explore'],['Venues','/venues'],['Newcomer Zone','/newcomer-zone'],['My Matches','/my-matches']]
 return <><a href="#main-content" className="skip">Skip to content</a><header className="site-header"><div className="wrap nav-inner">
  <Brand/><nav className="nav-desktop" aria-label="Main navigation">{nav.map(([label,path])=><NavLink end={path===home} key={path} to={path}>{label}</NavLink>)}</nav>
  <div className="nav-actions"><Link className="btn btn-primary nav-host" to="/host-match"><Plus size={18}/> Host a Match</Link>
   {user?<><div className="notice-wrap"><button className="icon-button ring-button" onClick={()=>setNotices(!notices)} aria-label={'Notifications, '+count+' unread'} aria-expanded={notices}><Bell size={20}/>{count>0&&<em>{count}</em>}</button>
    {notices&&<div className="dropdown"><div className="section-head"><h3>Notifications</h3><button className="icon-button" aria-label="Close notifications" onClick={()=>setNotices(false)}><X size={16}/></button></div>
    {!personal?.notifications.length&&<p>You’re all caught up.</p>}{personal?.notifications.slice(0,4).map(n=><Link key={n.id} className="notice-preview" to={n.href} onClick={()=>{setNotices(false);if(!n.read_at)void act('/notifications/read',{id:n.id},'')}}><strong>{n.title}</strong><small>{n.body}</small></Link>)}<Link className="text-link" to="/notifications" onClick={()=>setNotices(false)}>View all notifications <ArrowRight size={15}/></Link></div>}
   </div><Link to="/profile" aria-label="Your profile"><Avatar name={user.name} src={user.avatar}/></Link></>:<Link className="nav-sign" to="/login">Log in</Link>}
   <button className="icon-button mobile-menu-button" aria-expanded={menu} aria-label="Toggle navigation" onClick={()=>setMenu(!menu)}>{menu?<X/>:<Menu/>}</button>
  </div>
 </div>{menu&&<nav className="mobile-menu" aria-label="More navigation">{nav.map(([label,path])=><Link key={path} to={path} onClick={()=>setMenu(false)}>{label}</Link>)}<Link to={user?'/support':'/register'} onClick={()=>setMenu(false)}>{user?'Help and support':'Create account'}</Link></nav>}</header>
 <main id="main-content"><Outlet/></main>
 <footer className="footer"><div className="wrap footer-main"><div><Brand/><p>Find Your Game. Meet Your Team.</p></div><nav aria-label="Footer links"><Link to="/about">About</Link><Link to="/contact">Contact</Link><Link to="/privacy-policy">Privacy</Link><Link to="/terms">Terms</Link><Link to="/admin/login">Admin console</Link></nav></div><div className="wrap footer-foot"><span>© {new Date().getFullYear()} SlotIn</span><span>{demo?'Local development demo · Illustrative listings':'Made for Kerala’s sports communities'}</span></div></footer>
 <nav className="bottom-nav" aria-label="Mobile navigation">{[[Home,'Home',home],[Compass,'Explore','/explore'],[Plus,'Host','/host-match'],[CalendarCheck,'My Matches','/my-matches'],[UserRound,'Profile',user?'/profile':'/login']].map(([Icon,label,path])=>{
  const Item=Icon as typeof Home
  return <NavLink key={String(label)} end={label==='Home'} to={String(path)} className={label==='Host'?'mobile-host':undefined}><Item size={21}/><span>{String(label)}</span></NavLink>
 })}</nav></>
}

const sportOrder=['football','badminton','cricket','basketball','volleyball','tennis','table-tennis','running']
export function SportsStrip() {
 const {catalog}=useStore()
 const sports=[...(catalog?.sports??[])].sort((a,b)=>(sportOrder.includes(a.id)?sportOrder.indexOf(a.id):99)-(sportOrder.includes(b.id)?sportOrder.indexOf(b.id):99))
 return <div className="sports-strip">{sports.slice(0,8).map((sport,index)=><Link key={sport.id} className={'sport-tile color-'+index} to={'/explore?sport='+sport.id}><span><SportIcon sport={sport}/></span><strong>{sport.name}</strong></Link>)}</div>
}
function QuickSearch({initialCity=''}:{initialCity?:string}) {
 const {catalog}=useStore()
 const navigate=useNavigate()
 function submit(e:FormEvent<HTMLFormElement>) {
  e.preventDefault()
  const params=new URLSearchParams()
  for(const [name,value] of new FormData(e.currentTarget)) if(value)params.set(name,String(value))
  navigate('/explore'+(params.size?'?'+params:''))
 }
 return <form className="quick-search" onSubmit={submit}>
  <label><span className="search-icon"><MapPin size={21}/></span><span><strong>City</strong><select aria-label="Select city" name="city" defaultValue={initialCity}><option value="">Select city</option>{[...(catalog?.cities??[])].sort((a,b)=>a.id==='tvm'?-1:b.id==='tvm'?1:a.name.localeCompare(b.name)).map(city=><option key={city.id} value={city.id}>{city.name}</option>)}</select></span></label>
  <label><span className="search-icon"><Telescope size={21}/></span><span><strong>Sport</strong><select aria-label="Select sport" name="sport"><option value="">Select sport</option>{catalog?.sports.map(sport=><option key={sport.id} value={sport.id}>{sport.name}</option>)}</select></span></label>
  <label><span className="search-icon"><CalendarDays size={20}/></span><span><strong>Date</strong><input aria-label="Select date" name="date" type="date" min={today()}/></span></label>
  <button className="btn btn-primary" type="submit"><Search size={18}/> Search Matches</button>
 </form>
}
const faq=[
 ['Do I need a team to join?','You can join as an individual. Find an open match with room for another player and confirm your spot.'],
 ['Can beginners use SlotIn?','Yes. Choose Beginner or Casual in Explore Matches, or visit the Newcomer Zone to find beginner-friendly groups.'],
 ['How much does it cost to play?','Each match lists its cost per player in INR. You can filter for free games. For a paid game, confirm payment arrangements with the host at the venue.'],
 ['How do I host a match?','Create an account, choose a listed venue and submit your match. SlotIn reviews it before it appears in Explore Matches.'],
 ['Does joining reserve the venue?','Joining confirms your place in the group. Contact the venue directly to confirm court or turf availability.']
]
export function Landing() {
 const {catalog,catalogError,refresh,user}=useStore()
 const featured=catalog?.venues.filter(venue=>['greenfield','jimmy-george','panampilly'].includes(venue.id))
 const venues=featured?.length?featured:catalog?.venues.slice(0,3)
 const games=catalog?.matches.filter(isUpcoming).slice(0,3)
 return <div className="wrap landing">
  <section className="hero">
   <img className="hero-image" src="/media/hero.webp" alt="Community football players on a Kerala turf at dusk" fetchPriority="high"/>
   <div className="hero-shade"/>
   <div className="hero-content"><span className="hero-location"><MapPin size={15}/> Community sports across Kerala</span><h1>Your Next Game<br/><span>Starts Here.</span></h1>
    <p>Discover nearby matches, meet new teammates and play the sports you love.</p>
    <div className="hero-buttons"><Link className="btn btn-primary" to="/explore">Find a Match <ArrowRight size={19}/></Link><Link className="btn btn-glass" to="/host-match"><Plus size={19}/> Host a Match</Link></div>
   </div>
  </section>
  <div className="quick-wrap"><QuickSearch/></div>
  <ErrorBox message={catalogError} retry={()=>void refresh()}/>
  <section className="feed-section"><SectionHead title="Popular Sports" description="Pick a sport and see who’s playing." link="/explore" label="Explore all sports"/>{catalog?<SportsStrip/>:<Skeleton/>}</section>
  <section className="feed-section"><SectionHead title="Upcoming Matches Near You" description="Find a game and grab an open spot." link="/explore" label="View all matches"/>{games?games.length?<div className="card-grid">{games.map(match=><MatchCard key={match.id} match={match}/>)}</div>:<Empty title="No upcoming matches yet" action={<Link to="/host-match" className="btn btn-primary">Host a Match</Link>}/>:<Skeleton/>}</section>
  <section className="feed-section"><SectionHead title="Featured Sports Venues" description="Discover local turfs, courts and training grounds." link="/venues" label="Explore venues"/>{venues?venues.length?<div className="card-grid">{venues.map(venue=><VenueCard key={venue.id} venue={venue}/>)}</div>:<Empty title="No venues listed yet"/>:<Skeleton/>}</section>
  <section className="feed-section"><SectionHead title="How SlotIn Works"/><div className="card-grid how-grid">{[[Telescope,'Select your favourite sport','Browse the sports you enjoy or try something new.'],[MapPin,'Discover a nearby match','Choose a game that fits your city, schedule and skill level.'],[Users,'Join a team and start playing','Confirm your spot and meet your teammates at the venue.']].map(([Icon,title,body])=>{const Item=Icon as typeof MapPin;return <article className="surface" key={String(title)}><span className="mini-icon"><Item size={24}/></span><h3>{String(title)}</h3><p>{String(body)}</p></article>})}</div></section>
  <section className="feed-section newcomer-banner"><div><span className="mini-icon"><Handshake size={24}/></span><h2>New to the City?</h2><p>Find people who play at your pace. Join a local newcomer pool and meet teammates through the sports you enjoy.</p><Link className="btn btn-primary" to="/newcomer-zone">Explore Newcomer Zone <ArrowRight size={17}/></Link></div><img src="/media/newcomers.webp" alt="Local players meeting at a sports ground" loading="lazy"/></section>
  <section className="feed-section"><SectionHead title="Benefits of Joining SlotIn"/><div className="card-grid how-grid">{[[Footprints,'Play on your schedule','Filter by city, date, price and the level that suits you.'],[Handshake,'Meet local players','Build a regular crew through pickup games and newcomer pools.'],[ShieldCheck,'Stay in control','Choose what to share and report concerns to the moderation team.']].map(([Icon,title,body])=>{const Item=Icon as typeof MapPin;return <article className="surface" key={String(title)}><span className="mini-icon"><Item size={23}/></span><h3>{String(title)}</h3><p>{String(body)}</p></article>})}</div></section>
  <section className="feed-section faq"><SectionHead title="Frequently Asked Questions"/>{faq.map(([q,a])=><details key={q}><summary>{q}<ChevronDown size={18}/></summary><p>{a}</p></details>)}</section>
  <section className="feed-section final-cta"><h2>Ready for your next game?</h2><p>Find your game. Meet your team.</p><Link className="btn btn-white" to={user?'/explore':'/register'}>{user?'Explore matches':'Create an account'} <ArrowRight size={18}/></Link></section>
 </div>
}

export function Explore() {
 const {catalog}=useStore()
 const [params,setParams]=useSearchParams()
 const [list,setList]=useState(false)
 const [show,setShow]=useState(false)
 const val=(key:string)=>params.get(key)||''
 const change=(key:string,value:string)=>{
  const next=new URLSearchParams(params)
  if(value)next.set(key,value);else next.delete(key)
  if(key==='city')next.delete('locality')
  if(key!=='page')next.delete('page')
  setParams(next,{replace:true})
 }
 const query=params.toString()
 const {data:results,error,reload}=useData<{matches:Match[];total:number;page:number;pageSize:number}>('/discover'+(query?'?'+query:''))
 const matches=results?.matches
 function select(name:string,label:string,options:[string,string][]) {
  return <label key={name}>{label}<select value={val(name)} onChange={event=>change(name,event.target.value)}><option value="">Any</option>{options.map(([value,title])=><option key={value} value={value}>{title}</option>)}</select></label>
 }
 const locality=catalog?.cities.find(city=>city.id===val('city'))?.localities??[]
 return <div className="wrap page"><Header title="Explore Matches" description="Find a game that fits your city, schedule and level." action={<Link to="/host-match" className="btn btn-primary"><Plus size={18}/> Host a Match</Link>}/>
  <div className="browse-layout"><aside className={'surface filters '+(show?'filters-open':'')}><div className="section-head"><h3>Filters</h3><button className="text-link" onClick={()=>setParams({})}>Reset</button><button className="icon-button filter-close" onClick={()=>setShow(false)} aria-label="Close filters"><X size={19}/></button></div>
   {select('city','City',catalog?.cities.map(city=>[city.id,city.name])??[])}
   {select('locality','Locality',locality.map(item=>[item,item]))}
   {select('sport','Sport',catalog?.sports.map(sport=>[sport.id,sport.name])??[])}
   <label>Date<input type="date" value={val('date')} onChange={e=>change('date',e.target.value)}/></label>
   {select('time','Time',['Morning','Afternoon','Evening'].map(item=>[item,item]))}
   {select('skill','Skill level',[...new Set(catalog?.sports.flatMap(s=>s.levels)??levels)].map(item=>[item,item]))}
   {select('price','Price',[['free','Free matches'],['paid','Paid matches']])}
   <label>Maximum price (₹)<input type="number" min="0" value={val('cost')} onChange={e=>change('cost',e.target.value)}/></label>
   {select('status','Match status',['Open','Filling fast','Full','Live'].map(item=>[item,item]))}
   {[['slots','Available slots'],['beginner','Beginner friendly'],['newcomer','Newcomer friendly']].map(([key,label])=><label key={key} className="check"><input type="checkbox" checked={Boolean(val(key))} onChange={e=>change(key,e.target.checked?'1':'')}/>{label}</label>)}
   <button className="btn btn-primary filter-close" onClick={()=>setShow(false)}>Show {results?.total??0} matches</button>
  </aside><section className="browse-content"><div className="toolbar"><label className="search-field"><Search size={19}/><input aria-label="Search matches" type="search" placeholder="Search matches, venues or sports" value={val('q')} onChange={e=>change('q',e.target.value)}/></label><button className="btn btn-outline filter-close" onClick={()=>setShow(true)}><SlidersHorizontal size={17}/> Filters</button></div>
   <div className="results-bar"><strong>{results?results.total+' matches':'Matches'}</strong><div><select aria-label="Sort matches" value={val('sort')} onChange={e=>change('sort',e.target.value)}><option value="">Recommended</option><option value="nearest">Nearest by locality</option><option value="earliest">Earliest</option><option value="price">Lowest price</option><option value="slots">Most available slots</option></select><button className="icon-button ring-button" aria-label={list?'Switch to grid view':'Switch to list view'} aria-pressed={list} onClick={()=>setList(!list)}><List size={19}/></button></div></div>
   <ErrorBox message={error} retry={reload}/>{matches?matches.length?<div className={list?'card-list':'card-grid explore-grid'}>{matches.map(match=><MatchCard key={match.id} match={match}/>)}</div>:<Empty title="No matches found" body="Try a different city, sport or date." action={<button className="btn btn-soft" onClick={()=>setParams({})}>Clear filters</button>}/>:!error&&<Skeleton/>}
   {results&&results.total>results.pageSize&&<nav className="results-bar spaced" aria-label="Match pages">
    <button className="btn btn-outline" disabled={results.page<=1} onClick={()=>change('page',String(results.page-1))}>Previous</button>
    <span>Page {results.page} of {Math.ceil(results.total/results.pageSize)}</span>
    <button className="btn btn-outline" disabled={results.page*results.pageSize>=results.total} onClick={()=>change('page',String(results.page+1))}>Next</button>
   </nav>}
  </section></div>
 </div>
}

export function HomePage() {
 const {user,catalog,personal}=useStore()
 const {data:profile}=useData<Profile>('/profile')
 const {data:pools}=useData<Pool[]>('/pools')
 const {data:myMatches}=useData<Match[]>('/mine')
 const city=catalog?.cities.find(item=>item.id===user?.city_id)
 const matches=catalog?.matches.filter(isUpcoming)??[]
 const next=myMatches?.find(isUpcoming)
 const {data:recommendations}=useData<{matches:Match[]}>('/discover?slots=1')
 const recommended=recommendations?.matches.slice(0,3)??[]
 const availablePools=pools?.filter(pool=>!pool.assigned_match&&pool.active&&slots(pool)>0&&+new Date(pool.starts_at)>Date.now()).sort((a,b)=>Number(b.city_id===city?.id)-Number(a.city_id===city?.id)).slice(0,3)??[]
 const assigned=pools?.filter(pool=>pool.assigned_match&&belongs(personal?.pools,pool.id))??[]
 const groups=[['Recommended Matches',recommended],['Almost Full Matches',matches.filter(m=>slots(m)>0&&slots(m)<=3).slice(0,3)],['Newcomer-Friendly Matches',matches.filter(m=>m.newcomer&&slots(m)>0).slice(0,3)]] as const
 return <div className="wrap page">
  <section className="home-banner"><div><span className="tag"><MapPin size={15}/>{city?.name??'Kerala'}</span><h1>Hey, {user?.name.split(' ')[0]}!</h1><p>Ready for your next game?</p></div>{user?.avatar?<Avatar name={user.name} src={user.avatar} size="large"/>:<Sparkles size={80}/>}</section>
  <div className="home-search"><QuickSearch initialCity={city?.id}/></div>
  <section className="feed-section"><SectionHead title="Your Upcoming Match" link="/my-matches" label="My Matches"/>{next?<article className="surface upcoming"><div><span className="tag">{next.sport_name}</span><h3>{next.title}</h3><p>{next.venue_name} · {new Date(next.starts_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})}</p><p>Starts in {Math.max(1,Math.ceil((+new Date(next.starts_at)-Date.now())/3600000))} hours</p></div><div className="button-row"><Link className="btn btn-primary" to={'/matches/'+next.id}>View details</Link><Directions address={next.address}/></div></article>:<Empty title="No upcoming match booked" action={<Link className="btn btn-primary" to="/explore">Find a match</Link>}/>}</section>
  <div className="quick-actions">{[[Compass,'Find a match','/explore'],[Plus,'Host a match','/host-match'],[LocateFixed,'Explore venues','/venues'],[Users,'Join newcomer pool','/newcomer-zone']].map(([Icon,label,path])=>{const Item=Icon as typeof Compass;return <Link className="surface" key={String(path)} to={String(path)}><Item size={22}/>{String(label)}<ArrowRight size={16}/></Link>})}</div>
  {assigned.length>0&&<section className="feed-section"><SectionHead title="Newcomer Pool Assignments" link="/newcomer-zone" label="View pools"/><div className="stack">{assigned.map(pool=><article className="surface match-row" key={pool.id}><div><h3>{pool.name}</h3><p>{pool.sport_name} · {pool.city_name}</p></div><Link className="btn btn-soft" to={'/matches/'+pool.assigned_match}>View assigned match <ArrowRight size={16}/></Link></article>)}</div></section>}
  <section className="feed-section"><SectionHead title="Browse by Sport" link="/profile/edit" label="Edit favourites"/>{profile?.sports.length?<div className="chips">{profile.sports.map(preference=><Link className="tag" key={preference.sport_id} to={'/explore?sport='+preference.sport_id}>{catalog?.sports.find(sport=>sport.id===preference.sport_id)?.name??preference.sport_id} ? {preference.level}</Link>)}</div>:<SportsStrip/>}</section>
  {groups.map(([title,items])=><section className="feed-section" key={title}><SectionHead title={title} link="/explore"/>{items.length?<div className="card-grid">{items.map(m=><MatchCard key={m.id} match={m}/>)}</div>:<Empty title="No matching games yet" action={<Link to="/host-match" className="btn btn-soft">Host a match</Link>}/>}</section>)}
  <section className="feed-section"><SectionHead title="Nearby Venues" link="/venues"/><div className="card-grid">{catalog?.venues.filter(v=>!city||v.city_id===city.id).slice(0,3).map(venue=><VenueCard key={venue.id} venue={venue}/>)}</div></section>
  <section className="feed-section"><SectionHead title="Available Newcomer Pools" link="/newcomer-zone" label="Browse pools"/>{availablePools.length?<div className="card-grid">{availablePools.map(pool=><article className="surface stack" key={pool.id}><span className="tag">{pool.sport_name}</span><h3>{pool.name}</h3><p>{pool.locality} ? {slots(pool)} spots left</p><Link className="text-link" to={'/newcomer-pools/'+pool.id}>View pool <ArrowRight size={16}/></Link></article>)}</div>:<Empty title="No pools have open spots right now"/>}</section>
  <section className="feed-section"><SectionHead title="Announcements"/>{personal?.announcements.length?<div className="stack">{personal.announcements.map(item=><article className="surface" key={item.id}><h3>{item.title}</h3><p>{item.body}</p></article>)}</div>:<Empty title="No announcements right now"/>}</section>
 </div>
}

export function InfoPage({kind}:{kind:string}) {
 const {data:config}=useData<{support:string;demo:boolean}>('/platform')
 const content:Record<string,[string,string]>={
  about:['About SlotIn','SlotIn helps people across Kerala discover local sports, find teammates and join community games. We support casual players, established groups and people who are new to their city.'],
  contact:['Contact SlotIn','Contact the support team for account help, partnership questions or corrections to venue listings.'],
  support:['Help and Support','For match logistics, contact your group in match chat. Report safety concerns or inaccurate listings to the moderation team.'],
  privacy:['Privacy Policy','SlotIn uses your account details to operate the service. Other players do not receive your email address or phone number. You can choose whether to show your name and photo in match and chat contexts. Reports and supporting screenshots are available to authorized staff. You can delete your account from Settings.'],
  terms:['Terms of Use','Treat other players with respect. Use public listed venues, follow the venue and match rules, and confirm venue availability with its operator. Keep private contact information out of group chat. SlotIn may review reports, remove content and suspend accounts that violate community rules.']
 }
 const [title,body]=content[kind]
 return <div className="wrap page narrow"><Header title={title}/><div className="surface stack"><CircleHelp size={32} className="purple"/><p>{body}</p>{config&&!config.demo&&<a className="text-link" href={'mailto:'+config.support}>{config.support}</a>}{['contact','support'].includes(kind)&&<Link className="btn btn-primary" to="/my-reports">Submit or track a report</Link>}</div></div>
}
