import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { Monitor, Moon, Sun } from 'lucide-react'
import { api, useStore } from './state'

type Preference='light'|'dark'|'system'
type ColorScheme='light'|'dark'
const storageKey='slotin.theme'
const query='(prefers-color-scheme: dark)'
const options=[['light','Light Mode',Sun],['dark','Dark Mode',Moon],['system','System Default',Monitor]] as const
const parse=(value:string|null):Preference|null=>value==='light'||value==='dark'||value==='system'?value:null

function devicePreference(){
 try{return parse(localStorage.getItem(storageKey))}catch{return null}
}

type Theme={preference:Preference;scheme:ColorScheme;choose:(value:Preference)=>void}
const Context=createContext<Theme|null>(null)

export function ThemeProvider({children}:{children:ReactNode}){
 const {user,admin,notify,refreshSession}=useStore()
 const adminRoute=useLocation().pathname.startsWith('/admin/')
 const account=adminRoute?admin:user
 const accountId=account?.id
 const saved=account?.theme_preference
 const active=useRef<string|undefined>(undefined)
 const pending=useRef(new Map<string,Promise<unknown>>())
 const confirmed=useRef(new Map<string,Preference>())
 const [preference,setPreference]=useState<Preference>(()=>devicePreference()??'system')
 const [systemDark,setSystemDark]=useState(()=>matchMedia(query).matches)
 const scheme:ColorScheme=preference==='system'?(systemDark?'dark':'light'):preference

 const apply=useCallback((value:Preference)=>{
  setPreference(value)
  try{localStorage.setItem(storageKey,value)}catch{/* Browser storage is optional. */}
 },[])
 const save=useCallback((value:Preference,id:string,staff:boolean,previousValue?:Preference)=>{
  const previous=pending.current.get(id)??Promise.resolve()
  const work=previous.then(()=>api('/auth/theme','PUT',{accountId:id,admin:staff,preference:value}))
   .then(()=>{confirmed.current.set(id,value)})
   .catch(()=>{
    if(pending.current.get(id)!==work||active.current!==id)return
    const fallback=confirmed.current.get(id)??previousValue
    if(fallback&&devicePreference()===value)apply(fallback)
    notify('Unable to save the account theme. Please try again.')
   })
   .finally(()=>{
    if(pending.current.get(id)!==work)return
    pending.current.delete(id)
    if(active.current===id)void refreshSession(staff).catch(()=>undefined)
   })
  pending.current.set(id,work)
 },[apply,notify,refreshSession])

 useLayoutEffect(()=>{
  if(accountId===active.current)return
  active.current=accountId
  if(!accountId||pending.current.has(accountId))return
  if(saved){confirmed.current.set(accountId,saved);apply(saved);return}
  const local=devicePreference()
  if(local)save(local,accountId,adminRoute)
 },[accountId,saved,adminRoute,apply,save])

 useLayoutEffect(()=>{
  document.documentElement.dataset.theme=scheme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',scheme==='dark'?'#100F24':'#1E1B4B')
 },[scheme])

 useEffect(()=>{
  const media=matchMedia(query)
  const system=()=>setSystemDark(media.matches)
  const storage=(event:StorageEvent)=>{
   if(event.storageArea===localStorage&&(event.key===storageKey||event.key===null))setPreference(parse(event.newValue)??'system')
  }
  media.addEventListener('change',system)
  window.addEventListener('storage',storage)
  return ()=>{media.removeEventListener('change',system);window.removeEventListener('storage',storage)}
 },[])

 const choose=useCallback((value:Preference)=>{
  const previous=devicePreference()??preference
  apply(value)
  if(accountId)save(value,accountId,adminRoute,previous)
 },[accountId,adminRoute,apply,preference,save])
 const theme=useMemo(()=>({preference,scheme,choose}),[preference,scheme,choose])
 return <Context.Provider value={theme}>{children}</Context.Provider>
}

export function useTheme(){
 const theme=useContext(Context)
 if(!theme)throw new Error('Theme provider missing.')
 return theme
}

export function ThemeToggle({label='Color theme',compact=false,preview=false,className=''}:{label?:string;compact?:boolean;preview?:boolean;className?:string}){
 const {preference,choose}=useTheme()
 return <div className={`theme-toggle${compact?' theme-compact':''}${preview?' theme-previews':''}${className?' '+className:''}`} role="group" aria-label={label}>
  {options.map(([value,name,Icon])=><button key={value} type="button" aria-pressed={preference===value}
   aria-label={name} title={compact?name:undefined} onClick={()=>choose(value)}>
    {preview&&<span aria-hidden="true" className={`theme-demo theme-demo-${value}`}><span className="theme-demo-nav"><img src="/slotin-icon.svg" alt=""/><i/><i/><i/></span><span className="theme-demo-main"><i/><span/><span/><span/></span></span>}
    <span className="theme-option-label"><Icon size={16} aria-hidden="true"/>{!compact&&<span>{name}</span>}</span></button>)}
 </div>
}
