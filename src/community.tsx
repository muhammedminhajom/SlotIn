import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, CalendarDays, Clock, Flag, MapPin, Search, Users } from 'lucide-react'
import { useData, useStore } from './state'
import { belongs, dateText, isUpcoming, slots, venueHours, venueOpen, venueRate, timeKey, timeText, type Pool, type Profile } from './model'
import { Empty, ErrorBox, Header, MatchCard, SaveButton, SectionHead, Skeleton, SlotBar, VenueCard, useAction } from './ui'
import { VenueMap, VenueLocation, nearbyMatches, useLocationPoint } from './maps'
import { cityCenters, coordinates, distanceKm } from './maps-sdk'

export function Venues() {
 const {catalog,catalogError,refresh,user}=useStore()
 const [query,setQuery]=useState('')
 const [city,setCity]=useState('')
 const [sport,setSport]=useState('')
 const [rate,setRate]=useState('')
 const [open,setOpen]=useState(false)
 const [view,setMapView]=useState<boolean>()
 const mapView=view??user?.settings?.location?.view==='map'
 const radius=user?.settings?.location?.radius??20
 const location=useLocationPoint()
 const point=location.point
 const time=timeKey(new Date().toISOString())
 const venues=catalog?.venues.filter(v=>
  (!query||[v.name,v.city_name,v.locality,v.address].join(' ').toLowerCase().includes(query.toLowerCase().trim()))&&
  (!city||v.city_id===city)&&(!sport||v.sports.includes(sport))&&(!rate||v.rate!==null&&v.rate<=Number(rate))&&(!open||venueOpen(v,time)))
 const ordered=point&&venues?[...venues].sort((a,b)=>{
  const first=coordinates(a),second=coordinates(b)
  return (first?distanceKm(point,first):1e9)-(second?distanceKm(point,second):1e9)
 }):venues
 const venueIds=new Set(venues?.map(venue=>venue.id))
 const nearby=point?nearbyMatches((catalog?.matches??[]).filter(match=>venueIds.has(match.venue_id)),point)
  .filter(match=>distanceKm(point,coordinates(match)!)<=radius).slice(0,6):[]
 return <div className="wrap page"><Header title="Explore Venues" description="Discover turfs, courts and sports grounds across Kerala."/>
  <div className="surface venue-filter"><label className="search-field"><Search size={18}/><input type="search" aria-label="Search venues" placeholder="Search by venue or locality" value={query} onChange={e=>setQuery(e.target.value)}/></label><label>City<select value={city} onChange={e=>setCity(e.target.value)}><option value="">All cities</option>{catalog?.cities.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Sport<select value={sport} onChange={e=>setSport(e.target.value)}><option value="">All sports</option>{catalog?.sports.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label>Maximum hourly rate (₹)<input type="number" min={0} value={rate} onChange={e=>setRate(e.target.value)} placeholder="Any"/></label><label className="check"><input type="checkbox" checked={open} onChange={e=>setOpen(e.target.checked)}/>Open now</label></div>
  <div className="results-bar"><strong>{venues?.length??0} venues</strong><button className="text-link" onClick={()=>{setQuery('');setCity('');setSport('');setRate('');setOpen(false)}}>Reset filters</button></div><ErrorBox message={catalogError} retry={()=>void refresh()}/>
  <div className="button-row spaced"><button type="button" className="btn btn-outline" aria-pressed={!mapView} onClick={()=>setMapView(false)}>List View</button><button type="button" className="btn btn-outline" aria-pressed={mapView} onClick={()=>setMapView(true)}>Map View</button><button type="button" className="btn btn-outline" disabled={location.locating} onClick={location.locate}>{location.locating?'Locating…':'Use My Location'}</button></div>
  {location.notice&&<p role="status">{location.notice}</p>}
  {ordered?mapView?<VenueMap venues={ordered} point={point??(!ordered.some(v=>coordinates(v))?cityCenters[city]:null)}/>:ordered.length?<div className="card-grid">{ordered.map(v=>{const pin=coordinates(v);return <VenueCard key={v.id} venue={v} distance={point&&pin?distanceKm(point,pin):undefined}/>})}</div>:<Empty title="No venues found" body="Try a different city, sport or hourly rate."/>:<Skeleton/>}
  {point&&<section className="feed-section"><SectionHead title="Nearby Matches" description={`Upcoming matches at filtered venues within ${radius} km, measured in a straight line.`}/>{nearby.length?<div className="card-grid">{nearby.map(match=><MatchCard key={match.id} match={match}/>)}</div>:<p>No upcoming matches with mapped venues within {radius} km.</p>}</section>}
 </div>
}
export function VenueDetails() {
 const {id}=useParams()
 const {catalog,catalogError,refresh}=useStore()
 const [image,setImage]=useState(0)
 const venue=catalog?.venues.find(item=>item.id===id)
 if(!venue)return <div className="wrap page"><ErrorBox message={catalogError} retry={()=>void refresh()}/>{catalog?<Empty title="Venue unavailable" action={<Link className="btn btn-soft" to="/venues">Browse venues</Link>}/>:<Skeleton/>}</div>
 const matches=catalog?.matches.filter(item=>item.venue_id===id&&isUpcoming(item))??[]
 const time=timeKey(new Date().toISOString())
 return <div className="wrap page"><Link className="text-link back-link" to="/venues"><ArrowLeft size={17}/> Explore venues</Link><div className="detail-feature"><img src={venue.images[image]||'/media/football.webp'} alt={venue.name}/><div><span className="tag">{!venue.opening?'Hours unconfirmed':venueOpen(venue,time)?'Open now':'Closed now'}</span><h1>{venue.name}</h1><p><MapPin size={17}/> {venue.address}</p></div><SaveButton id={venue.id} venue/></div>
  {venue.images.length>1&&<div className="chips gallery-thumbs">{venue.images.map((src,i)=><button className="icon-button" key={i} aria-label={'View image '+(i+1)} aria-pressed={image===i} onClick={()=>setImage(i)}><img src={src} alt=""/></button>)}</div>}
  <div className="two-grid spaced"><section className="surface stack"><h2>Venue information</h2>{venue.description&&<p>{venue.description}</p>}<div className="chips">{venue.sports.map(s=><span className="tag" key={s}>{catalog?.sports.find(item=>item.id===s)?.name??s}</span>)}</div><p>{venue.amenities||'Contact the venue for amenity information.'}</p><p><Clock size={17}/> {venueHours(venue)}{venue.opening&&' IST'}</p><VenueLocation title={venue.name} address={venue.address} venue={venue}/></section>
  <section className="surface stack"><h2>{venue.bookable?'Reservations':venueRate(venue)}</h2>
   {venue.bookable?<Link className="btn btn-primary" to={'/booking?venue='+venue.id}>Book this venue <ArrowRight size={17}/></Link>:<p>Contact the venue to confirm availability and reserve your time.{!venue.contact_phone&&!venue.website?' The venue has yet to list a phone number or website.':''}</p>}
   {venue.contact_phone&&<a className="text-link" href={'tel:'+venue.contact_phone.replace(/[^+0-9]/g,'')}>Call {venue.contact_phone}</a>}
   {venue.website&&<a className="text-link" href={venue.website} target="_blank" rel="noopener noreferrer">Venue website</a>}
   <Link className={'btn '+(venue.bookable?'btn-outline':'btn-primary')} to={'/host-match?venue='+venue.id}>Host match here <ArrowRight size={17}/></Link>
   <Link className="text-link" to={'/my-reports?target='+encodeURIComponent('/venues/'+venue.id)}><Flag size={14}/> Report venue details</Link>
  </section></div>
  <section className="feed-section"><SectionHead title="Upcoming Matches at This Venue"/>{matches.length?<div className="card-grid">{matches.map(item=><MatchCard key={item.id} match={item}/>)}</div>:<Empty title="No upcoming matches at this venue"/>}</section>
 </div>
}

function PoolCard({pool,detail=false}:{pool:Pool;detail?:boolean}) {
 const {personal}=useStore()
 const {act}=useAction()
 const joined=belongs(personal?.pools,pool.id)
 const [busy,setBusy]=useState(false)
 const open=pool.active&&+new Date(pool.starts_at)>Date.now()&&!pool.assigned_match
 async function membership(){
  setBusy(true)
  await act('/pools/'+pool.id+'/member',{join:!joined},joined?'You left the pool':'You joined the newcomer pool')
  setBusy(false)
 }
 return <article className="listing-card"><div className="listing-photo"><img src={pool.image} alt="" loading="lazy"/><span className="badge good"><i/>{pool.skill}</span></div><div className="listing-body"><span className="tag">{pool.sport_name}</span><h3><Link to={'/newcomer-pools/'+pool.id}>{pool.name}</Link></h3><div className="listing-meta"><span><MapPin size={16}/>{pool.venue_name} · {pool.locality}, {pool.city_name}</span><span><CalendarDays size={16}/>{dateText(pool.starts_at)} · {timeText(pool.starts_at)}</span></div><SlotBar item={{...pool,filled:pool.filled}} label="members"/>
  <div className="listing-foot"><span>{joined?'Joined':open?slots(pool)?'Open':'Full':'Closed'}</span>{detail?<button disabled={busy||!joined&&(!open||!slots(pool))} className={'btn '+(joined?'btn-outline':'btn-primary')} onClick={()=>void membership()}>{joined?'Leave pool':'Join pool'}</button>:<Link className="btn btn-soft" to={'/newcomer-pools/'+pool.id}>{joined?'View pool':'Join pool'} <ArrowRight size={15}/></Link>}</div>
  {joined&&pool.assigned_match&&<Link className="btn btn-primary" to={'/matches/'+pool.assigned_match}>View assigned match</Link>}
 </div></article>
}
export function Newcomer({detail=false}:{detail?:boolean}) {
 const {id}=useParams()
 const {catalog,personal}=useStore()
 const {data,error,reload}=useData<Pool[]>('/pools')
 const {data:profile}=useData<Profile>('/profile')
 const [city,setCity]=useState('')
 const [sport,setSport]=useState('')
 const [locality,setLocality]=useState('')
 const [skill,setSkill]=useState('')
 const [period,setPeriod]=useState('')
 const [joinedOnly,setJoinedOnly]=useState(false)
 const [mapView,setMapView]=useState(false)
 const visible=data?.filter(p=>!id||p.id===id)
 const key=personal?.pools.map(p=>p.id).join(',')??''
 useEffect(()=>{reload()},[key,reload])
 const skills=[...new Set(catalog?.sports.flatMap(s=>s.levels))]
 const score=(p:Pool)=>Number(p.city_id===profile?.city_id)*6+Number(p.locality===profile?.locality)*4+
  Number(Boolean(profile?.sports.some(s=>s.sport_id===p.sport_id)))*5+Number(Boolean(profile?.sports.some(s=>s.sport_id===p.sport_id&&s.level===p.skill)))*3+
  Number(Boolean(profile?.availability?.includes(+timeKey(p.starts_at).slice(0,2)<12?'Morning':+timeKey(p.starts_at).slice(0,2)<16?'Afternoon':'Evening')))*2
 const pools=visible?.filter(p=>{
  if(detail)return true
  const hour=+timeKey(p.starts_at).slice(0,2)
  return (!city||city===p.city_id)&&(!locality||locality===p.locality)&&(!sport||sport===p.sport_id)&&(!skill||skill===p.skill)&&
   (!period||period===(hour<12?'Morning':hour<16?'Afternoon':'Evening'))&&(!joinedOnly||belongs(personal?.pools,p.id))
 }).sort((a,b)=>score(b)-score(a))
 const games=catalog?.matches.filter(item=>item.beginner&&isUpcoming(item)&&(!city||item.city_id===city)&&(!sport||item.sport_id===sport)).slice(0,3)??[]
 return <div className="wrap page">
  {detail?<><Link className="text-link back-link" to="/newcomer-zone"><ArrowLeft size={17}/> Newcomer Zone</Link><Header title={pools?.[0]?.name??'Newcomer Pool'}/></>:<>
   <section className="newcomer-banner"><div><span className="mini-icon"><Users size={25}/></span><h1>New City. New Friends. New Games.</h1><p>Find players at your level and build a team through local newcomer pools.</p><a className="btn btn-primary" href="#pools">Browse newcomer pools <ArrowRight size={18}/></a></div><img src="/media/newcomers.webp" alt="Local players meeting at a sports ground"/></section>
   <div className="surface venue-filter spaced"><label>City<select value={city} onChange={e=>{setCity(e.target.value);setLocality('')}}><option value="">Any city</option>{catalog?.cities.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Sport<select value={sport} onChange={e=>setSport(e.target.value)}><option value="">Any sport</option>{catalog?.sports.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label>Locality<select value={locality} onChange={e=>setLocality(e.target.value)}><option value="">Any locality</option>{(catalog?.cities.find(c=>c.id===city)?.localities??[]).map(item=><option key={item}>{item}</option>)}</select></label><label>Skill<select value={skill} onChange={e=>setSkill(e.target.value)}><option value="">Any skill</option>{skills.map(item=><option key={item}>{item}</option>)}</select></label><label>Playing time<select value={period} onChange={e=>setPeriod(e.target.value)}><option value="">Any time</option>{['Morning','Afternoon','Evening'].map(item=><option key={item}>{item}</option>)}</select></label><label className="check"><input type="checkbox" checked={joinedOnly} onChange={e=>setJoinedOnly(e.target.checked)}/>My pools</label></div>
  </>}
  <section className="feed-section" id="pools">{!detail&&<SectionHead title="Newcomer Pools"/>}<ErrorBox message={error} retry={reload}/>{pools?pools.length?<div className={detail?'narrow pool-details':'card-grid'}>{pools.map(p=><PoolCard key={p.id} pool={p} detail/>)}</div>:<Empty title="No matching pools" body="Try a different sport, city or playing time."/>:<Skeleton/>}</section>
  {pools&&pools.length>0&&<section className="feed-section stack"><button type="button" className="btn btn-outline" aria-expanded={mapView} onClick={()=>setMapView(value=>!value)}>{mapView?'Hide pool venue map':'Show pool venue map'}</button>{mapView&&<VenueMap venues={(catalog?.venues??[]).filter(venue=>pools.some(pool=>pool.venue_id===venue.id))}/>}</section>}
  {!detail&&<section className="feed-section"><SectionHead title="Beginner-Friendly Games" link="/explore?beginner=1"/>{games.length?<div className="card-grid">{games.map(m=><MatchCard key={m.id} match={m}/>)}</div>:<Empty title="No matching beginner games"/>}</section>}
 </div>
}

