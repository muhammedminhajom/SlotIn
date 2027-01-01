import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Activity, ArrowRight, ArrowUpRight, Bookmark, CalendarDays, Check, ChevronRight, Dribbble, Footprints, Heart, Icon, MapPin, Search, Sparkles, Timer, Users, Volleyball, X, type IconNode } from 'lucide-react'
import { belongs, dateText, money, slots, status, timeKey, timeRange, venueHours, venueOpen, venueRate, type Match, type Sport, type Venue } from './model'
import { api, useStore } from './state'
import { mapsUrl, type Coordinates } from './maps-sdk'

const brandIcon='/slotin-icon.svg'

export function BrandMark({size,className}:{size:number;className?:string}) {
 return <img className={className} src={brandIcon} width={size} height={size} alt=""/>
}

function BrandBadge() {
 return <svg className="brand-full-logo" width="100" height="100" viewBox="0 0 1024 1024" aria-hidden="true">
  <image href={brandIcon} x="262" y="110" width="500" height="500"/>
  <text className="brand-wordmark" x="512" y="880" textAnchor="middle" textLength="540" lengthAdjust="spacingAndGlyphs">Slot<tspan className="brand-in">In</tspan></text>
 </svg>
}

export function Brand({admin=false,full=false}:{admin?:boolean;full?:boolean}) {
 return <Link className={'brand'+(full?' brand-full':'')} to={admin?'/admin/dashboard':'/'} aria-label={admin?'SlotIn admin':'SlotIn home'}>
  {full?<BrandBadge/>:<><BrandMark size={37} className="brand-mark"/>
  <span className="brand-wordmark">Slot<span className="brand-in">In</span>{admin&&<small>Admin Dashboard</small>}</span></>}
 </Link>
}
export function BrandIntro() {
 const [show,setShow]=useState(()=>!matchMedia('(prefers-reduced-motion: reduce)').matches)
 return show?<div className="brand-intro" aria-hidden="true" onAnimationEnd={event=>{
  if(event.target===event.currentTarget)setShow(false)
 }}><BrandBadge/></div>:null
}
export function Avatar({name,src,size=''}:{name:string;src?:string|null;size?:string}) {
 return src?<img className={'avatar '+size} src={src} alt={name}/>:<span aria-label={name} className={'avatar '+size}>{name.split(' ').slice(0,2).map(word=>word[0]).join('').toUpperCase()}</span>
}
export function Header({title,description,action}:{title:string;description?:string;action?:ReactNode}) {
 return <div className="page-heading"><div><h1>{title}</h1>{description&&<p>{description}</p>}</div>{action}</div>
}
export function SectionHead({title,description,link,label}:{title:string;description?:string;link?:string;label?:string}) {
 return <div className="section-head"><div><h2>{title}</h2>{description&&<p>{description}</p>}</div>{link&&<Link className="text-link" to={link}>{label||'View all'} <ArrowRight size={16}/></Link>}</div>
}
export function Empty({title='Nothing here yet',body,action}:{title?:string;body?:string;action?:ReactNode}) {
 return <div className="empty"><Search size={30}/><h3>{title}</h3>{body&&<p>{body}</p>}{action}</div>
}
export function Skeleton({branded=false}:{branded?:boolean}={}) {
 return <div role="status" aria-label="Loading">{branded&&<img className="brand-mark" src="/slotin-icon.svg" width="37" height="37" alt=""/>}<div className="card-grid">{[1,2,3].map(id=><div key={id} className="skeleton"/>)}</div></div>
}
export function ErrorBox({message,retry}:{message?:string;retry?:()=>void}) {
 return message?<div className="error" role="alert">{message} {retry&&<button type="button" className="text-link" onClick={retry}>Try again</button>}</div>:null
}
export function Modal({title,children,onClose}:{title:string;children:ReactNode;onClose:()=>void}) {
 const ref=useRef<HTMLDialogElement>(null)
 const heading=useId()
 useEffect(()=>{const el=ref.current;el?.showModal();return ()=>el?.close()},[])
 return <dialog ref={ref} aria-labelledby={heading} onCancel={event=>{event.preventDefault();onClose()}} onClick={event=>{if(event.target===event.currentTarget)onClose()}}><div className="modal-inner">
  <div className="modal-head"><h2 id={heading}>{title}</h2><button type="button" className="icon-button" aria-label="Close" onClick={onClose}><X size={20}/></button></div>{children}
 </div></dialog>
}
export function useAction() {
 const {notify,refresh,user,restricted}=useStore()
 const pending=useRef(false)
 const navigate=useNavigate()
 const location=useLocation()
 function signedIn() {
  if(user)return true
  if(restricted){navigate('/account-restricted');return false}
  navigate('/login?next='+encodeURIComponent(location.pathname+location.search))
  return false
 }
 async function act(path:string,data:unknown,message:string,method='POST') {
  if(pending.current)return false
  pending.current=true
  try {
   await api(path,method,data)
   await refresh()
   if(message)notify(message)
   return true
  } catch(error) {
   notify((error as Error).message)
   return false
  }finally{pending.current=false}
 }
 return {act,signedIn}
}
const sportIcons={ball:Dribbble,volley:Volleyball,run:Footprints,activity:Activity}
const sportDrawings:Record<string,IconNode>={
 goal:[['circle',{cx:'12',cy:'12',r:'9',key:'ball'}],['path',{d:'m12 8 4 3-1.5 4.5h-5L8 11l4-3Zm0 0V3m4 8 4.5-1.5m-6 6 2.8 3.9m-7.8-3.9-2.8 3.9M8 11 3.5 9.5',key:'panels'}]],
 racket:[['path',{d:'m9.5 15 7.7-11.8 2.5 3-5 7.6 7-4.8.3 4.2L10 18l-.5-3ZM9.5 15l-3 2a2.4 2.4 0 1 0 2.7 4l3-2-2.7-4Z',key:'shuttle'}]],
 bat:[['path',{d:'M4 20 2.5 18.5l5.7-5.7 1.5 1.5L4 20ZM8 12l8-8a2 2 0 0 1 2.8 0l1.2 1.2a2 2 0 0 1 0 2.8l-8 8-4-4Z',key:'bat'}],['circle',{cx:'18',cy:'18',r:'2',key:'ball'}]],
 tennis:[['circle',{cx:'12',cy:'12',r:'9',key:'ball'}],['path',{d:'M5.5 6a9 9 0 0 1 12.5 12.5M6 18A9 9 0 0 1 18.5 5.5',key:'seams'}]],
 paddle:[['path',{d:'m8.5 15.5-4 4a1.4 1.4 0 1 1-2-2l4-4m1 2.5C4 12.5 5 7 8.7 4.6s8.2-.5 9.5 3.5c1.2 3.7-.6 7.7-4.3 8.7-2.3.6-4.5.2-6.4-.8ZM6 8l10 8',key:'paddle'}],['circle',{cx:'20',cy:'19',r:'1.6',key:'ball'}]]
}
export function SportIcon({sport,size=25}:{sport:Pick<Sport,'icon'>;size?:number}) {
 const drawing=sportDrawings[sport.icon]
 const Symbol=sportIcons[sport.icon as keyof typeof sportIcons]??Activity
 return drawing?<Icon iconNode={drawing} size={size} strokeWidth={1.65}/>:<Symbol size={size} strokeWidth={1.9}/>
}
export function Status({match}:{match:Match}) {
 const state=status(match)
 return <span className={'badge '+({'Open':'good','Filling fast':'warm','Live':'good','Cancelled':'danger','Rejected':'danger','Pending approval':'warm'}[state]??'neutral')}><i/>{state}</span>
}
export function SlotBar({item,label='players'}:{item:{capacity:number;filled:number};label?:string}) {
 return <div className="slot-block"><div><span><Users size={14}/> {item.filled}/{item.capacity} {label}</span><strong>{slots(item)?slots(item)+' spot'+(slots(item)===1?'':'s')+' left':'Full'}</strong></div><progress value={item.filled} max={item.capacity} aria-label={item.filled+' of '+item.capacity+' places filled'}/></div>
}
export function SaveButton({id,venue=false}:{id:string;venue?:boolean}) {
 const {personal}=useStore()
 const {act,signedIn}=useAction()
 const saved=belongs(venue?personal?.favourites:personal?.saved,id)
 const Icon=venue?Heart:Bookmark
 return <button type="button" className={'card-save '+(saved?'marked':'')} aria-label={saved?'Remove from saved':'Save '+(venue?'venue':'match')} aria-pressed={saved} onClick={()=>signedIn()&&act('/favourites/'+(venue?'venue':'match')+'/'+id,{saved:!saved},saved?'Removed from saved':'Saved to your profile')}><Icon size={18} fill={saved?'currentColor':'none'}/></button>
}
export function MatchCard({match}:{match:Match}) {
 const {personal,user}=useStore()
 const id=match.id
 const joined=belongs(personal?.joined,id)||match.host_id===user?.id
 return <article className="listing-card">
  <div className="listing-photo"><Link to={'/matches/'+id} aria-label={match.title}><img src={match.image} alt="" loading="lazy"/></Link><Status match={match}/><SaveButton id={id}/></div>
  <div className="listing-body"><span className="tag sport-tag">{match.sport_name}</span><h3><Link to={'/matches/'+id}>{match.title}</Link></h3>
   <div className="listing-meta"><span><MapPin size={16}/>{match.venue_name} · {match.locality}</span><span><CalendarDays size={16}/>{dateText(match.starts_at)} · {timeRange(match)}</span><span><Timer size={16}/>{match.skill} · Hosted by {match.host_name}</span></div>
   <SlotBar item={match}/>
   <div className="listing-foot"><div><strong>{money(match.price)}</strong>{match.price>0&&<small> / player</small>}</div><Link className="btn btn-soft btn-small" to={'/matches/'+id}>{joined||match.status!=='approved'?'View details':slots(match)?'Join match':match.waitlist?'Waiting list':'View details'} <ChevronRight size={15}/></Link></div>
  </div>
 </article>
}
export function VenueCard({venue,distance}:{venue:Venue;distance?:number}) {
 const {catalog}=useStore()
 const time=timeKey(new Date().toISOString())
 const open=venueOpen(venue,time)
 return <article className="listing-card"><div className="listing-photo"><Link to={'/venues/'+venue.id} aria-label={venue.name}><img src={venue.images[0]||'/media/football.webp'} alt="" loading="lazy"/></Link><span className={'badge '+(open?'good':'neutral')}><i/>{!venue.opening?'Hours unconfirmed':open?'Open now':'Closed now'}</span><SaveButton id={venue.id} venue/></div>
  <div className="listing-body"><h3><Link to={'/venues/'+venue.id}>{venue.name}</Link></h3><div className="listing-meta"><span><MapPin size={16}/>{venue.locality}, {venue.city_name}</span><span><Timer size={16}/>{venueHours(venue)}</span></div><div className="chips">{venue.sports.map(id=>catalog?.sports.find(s=>s.id===id)).filter(Boolean).map(s=><span key={s!.id} className="tag">{s!.name}</span>)}</div>
   {distance!==undefined&&<p>{distance.toFixed(1)} km away</p>}
   <div className="listing-foot"><div><strong>{venueRate(venue)}</strong></div><Link className="btn btn-soft btn-small" to={'/venues/'+venue.id}>View details <ChevronRight size={15}/></Link></div>
  </div></article>
}
export function Directions({address,location={}}:{address:string;location?:Coordinates}) {
 return <a className="btn btn-outline" href={mapsUrl(location,address,true)} target="_blank" rel="noopener noreferrer"><MapPin size={17}/> Get directions <ArrowUpRight size={14}/></a>
}
export function Toast() {
 const {toast,clearToast}=useStore()
 return toast?<div className="toast" role="status"><Sparkles size={18}/><span>{toast}</span><button type="button" aria-label="Dismiss message" onClick={clearToast}><X size={17}/></button></div>:null
}
export function Stepper({current,total}:{current:number;total:number}) {
 return <div className="stepper" aria-label={'Step '+current+' of '+total}>{Array.from({length:total},(_,i)=><div className={i+1<=current?'done':''} key={i}>{i+1<current?<Check size={14}/>:i+1}</div>)}</div>
}
export async function readPicture(file:File|undefined) {
 if(!file)return null
 if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>800000)throw new Error('Choose a PNG, JPEG or WebP under 800 KB.')
 return new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('Could not read this image.'));reader.readAsDataURL(file)})
}
