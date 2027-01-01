import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { setDisplayPreferences, type Catalog, type Personal, type User } from './model'

export class ApiError extends Error {
 constructor(message:string,readonly status:number,readonly code?:string) {super(message)}
}

export async function api<T=unknown>(path:string,method='GET',data?:unknown):Promise<T> {
 let response:Response
 try {
  response=await fetch('/api'+path,{method,headers:data===undefined?{}:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)})
 } catch {
  throw new ApiError('Could not connect to SlotIn. Check your connection and try again.',0)
 }
 const result=await response.json().catch(()=>null)
 if (!response.ok) {
  if (!path.startsWith('/auth/')&&(response.status===401||result?.code==='account_restricted')) {
   window.dispatchEvent(new CustomEvent('slotin:session',{detail:path.startsWith('/admin/')}))
  }
  throw new ApiError(result?.error||'SlotIn could not complete that request.',response.status,result?.code)
 }
 if (result===null)throw new ApiError('SlotIn returned an unexpected response. Try again.',response.status)
 return result as T
}

export function useData<T>(path:string|null) {
 const [state,setState]=useState<{path:string|null;data?:T;error?:string}>({path:null})
 const [revision,setRevision]=useState(0)
 const reload=useCallback(()=>setRevision(value=>value+1),[])
 useEffect(()=>{
  if(!path)return
  let live=true
  api<T>(path).then(data=>{if(live)setState({path,data})},error=>{
   if(live)setState(previous=>({path,data:previous.path===path?previous.data:undefined,error:error.message}))
  })
  return ()=>{live=false}
 },[path,revision])
 useEffect(()=>{
  if(!path)return
  const topics=path.startsWith('/admin/bookings')||path.startsWith('/bookings/')?['bookings']:path.startsWith('/admin/')?['admin']:path.startsWith('/discover')||path.startsWith('/matches/')?
   ['catalog','personal']:['/mine','/pools','/saved-list','/venue-requests'].includes(path)?['catalog','personal']:[]
  for(const topic of topics)window.addEventListener('slotin:'+topic,reload)
  return ()=>{for(const topic of topics)window.removeEventListener('slotin:'+topic,reload)}
 },[path,reload])
 return {data:state.path===path?state.data:undefined,error:state.path===path?state.error:undefined,reload}
}

type Session = {user:User|null;restricted:boolean;google:boolean;authEmail:boolean;appEmail:boolean}
const emptySession:Session={user:null,restricted:false,google:false,authEmail:false,appEmail:false}
type Store = {
 user:User|null; admin:User|null; loaded:boolean;  restricted:boolean; expired:boolean; google:boolean; authEmail:boolean; appEmail:boolean; authError?:string;
 catalog?:Catalog; catalogError?:string; personal?:Personal;
 refresh:()=>Promise<void>; refreshSession:(admin?:boolean)=>Promise<Session>;
 notify:(message:string)=>void; toast:string; clearToast:()=>void
}
const StoreContext=createContext<Store|null>(null)
export function StateProvider({children}:{children:ReactNode}) {
 const [session,setSession]=useState<Session|null>(null)
 const [admin,setAdmin]=useState<User|null>(null)
 const [authError,setAuthError]=useState<string>()
 const [expired,setExpired]=useState(false)
 const playerSession=useRef(false)
 const [catalog,setCatalog]=useState<Catalog>()
 const [catalogError,setCatalogError]=useState<string>()
 const [personal,setPersonal]=useState<{owner:string;data:Personal}>()
 const [toast,notify]=useState('')
 const onAdmin=useLocation().pathname.startsWith('/admin')
 const refreshSession=useCallback(async (staff=false)=>{
  try {
   const result=await api<Session>('/auth/session'+(staff?'?admin=1':''))
   if(staff)setAdmin(result.user)
   else {
    if (!result.user&&playerSession.current&&!result.restricted)setExpired(true)
    if (result.user)setExpired(false)
    playerSession.current=Boolean(result.user)
    setDisplayPreferences(result.user?result.user.settings?.general??{}:undefined)
    setSession(result)
   }
   setAuthError(undefined)
   return result
  } catch(error) {
   setAuthError((error as Error).message)
   throw error
  }
 },[])
 const refreshCatalog=useCallback(async ()=>{
  try {setCatalog(await api<Catalog>('/catalog'));setCatalogError(undefined)}
  catch(error){setCatalogError((error as Error).message)}
 },[])
 const userId=session?.user?.id
 const adminId=admin?.id
 const refreshPersonal=useCallback(async ()=>{
  if(!userId)return
  try {setPersonal({owner:userId,data:await api<Personal>('/me')})}
  catch(error) {
   if(error instanceof ApiError&&(error.status===401||error.code==='account_restricted'))setPersonal(undefined)
  }
 },[userId])
 const refresh=useCallback(async ()=>{await Promise.all([refreshCatalog(),refreshPersonal()])},[refreshCatalog,refreshPersonal])
 useEffect(()=>{
  void refreshSession().catch(()=>setSession(previous=>previous??emptySession))
  const change=(event:Event)=>{void refreshSession(Boolean((event as CustomEvent).detail)).catch(()=>undefined)}
  window.addEventListener('slotin:session',change)
  return ()=>window.removeEventListener('slotin:session',change)
 },[refreshSession])
 useEffect(()=>{
  if(onAdmin)void refreshSession(true).catch(()=>undefined)
 },[onAdmin,refreshSession])
 useEffect(()=>{
  void refresh()
  const update=()=>{if(document.visibilityState==='visible')void refresh()}
  window.addEventListener('focus',update)
  const interval=setInterval(update,25000)
  return ()=>{window.removeEventListener('focus',update);clearInterval(interval)}
 },[refresh])
 useEffect(()=>{
  if(onAdmin&&!adminId)return
  const stream=new EventSource('/api/events'+(onAdmin?'?admin=1':''))
  stream.onmessage=event=>{
   if(event.data==='connected'){
    window.dispatchEvent(new Event('slotin:bookings'))
    if(onAdmin)window.dispatchEvent(new Event('slotin:admin'))
    else void refresh()
   }
   if(event.data==='catalog')void refreshCatalog()
   if(event.data==='personal')void refreshPersonal()
   if(event.data==='session') {
    stream.close()
    window.dispatchEvent(new CustomEvent('slotin:session',{detail:onAdmin}))
   } else window.dispatchEvent(new Event('slotin:'+event.data))
  }
  return ()=>stream.close()
 },[onAdmin,adminId,userId,refresh,refreshCatalog,refreshPersonal])
 useEffect(()=>{
  if(!toast)return
  const id=setTimeout(()=>notify(''),4500)
  return ()=>clearTimeout(id)
 },[toast])
 return <StoreContext.Provider value={{
  user:session?.user??null,admin,loaded:session!==null,restricted:session?.restricted??false,
  google:session?.google??false,authEmail:session?.authEmail??false,appEmail:session?.appEmail??false,expired,authError,catalog,catalogError,personal:personal?.owner===userId?personal?.data:undefined,
  refresh,refreshSession,notify,toast,clearToast:()=>notify('')
 }}>{children}</StoreContext.Provider>
}
export function useStore() {
 const store=useContext(StoreContext)
 if(!store)throw new Error('Store provider missing.')
 return store
}
