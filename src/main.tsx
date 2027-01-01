import { lazy, Suspense, useEffect, useLayoutEffect, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, createRoutesFromElements, Link, Navigate, Outlet, Route, RouterProvider, useLocation } from 'react-router-dom'
import { StateProvider, useStore } from './state'
import { Layout, Landing, Explore, HomePage } from './discovery'
import { AboutPage, ContactPage, LegalPage } from './support-pages'
import './support.css'
import { AccountRestricted, AuthPage, Notifications, ProfileEdit, ProfilePage, Reports, SavedPage, bookingReturn } from './account'
import { Booking, FacilityBooking, MyBookings } from './booking'
import { Chat, HostPage, ManageMatch, MatchDetails, MyMatches } from './matches'
import { Newcomer, VenueDetails, Venues } from './community'
import { BrandIntro, Empty, ErrorBox, Skeleton, Toast } from './ui'
import '@fontsource/poppins/latin-400.css'
import '@fontsource/poppins/latin-500.css'
import '@fontsource/poppins/latin-600.css'
import '@fontsource/poppins/latin-700.css'
import './style.css'
import './maps.css'
import './theme.css'
import './settings.css'
import { ThemeProvider } from './theme'

const Settings=lazy(()=>import('./settings').then(module=>({default:module.Settings})))
const ConfirmEmailChange=lazy(()=>import('./settings').then(module=>({default:module.ConfirmEmailChange})))
const AdminRoute=lazy(()=>import('./admin').then(module=>({default:module.AdminRoute})))

function SettingsRuntime(){
 const {user}=useStore()
 const {pathname}=useLocation()
 const enabled=Boolean(user&&!pathname.startsWith('/admin'))
 const preferences=user?.settings
 useLayoutEffect(()=>{
  const root=document.documentElement
  const access=preferences?.accessibility
  const attrs={
   size:access?.size,contrast:access?.contrast,spacing:access?.spacing,underline:access?.underline,focus:access?.focus,
   motion:access?.motion,transitions:access?.transitions,targets:access?.targets,
   systemMotion:access?.systemMotion===false?'ignore':undefined,compact:preferences?.general?.compact
  }
  for(const [key,value] of Object.entries(attrs)){
   const attribute='data-slotin-'+key.replace(/[A-Z]/g,letter=>'-'+letter.toLowerCase())
   if(enabled&&value)root.setAttribute(attribute,String(value))
   else root.removeAttribute(attribute)
  }
 },[enabled,preferences])
 return null
}

function Guard({children}:{children:ReactNode}) {
 const {user,loaded,restricted,expired,authError,refreshSession}=useStore()
 const location=useLocation()
 if(!loaded)return <div className="wrap page"><Skeleton branded/></div>
 if(!user&&authError)return <div className="wrap page narrow"><ErrorBox message={authError} retry={()=>void refreshSession().catch(()=>undefined)}/></div>
 if(restricted)return <Navigate replace to="/account-restricted"/>
 if(user&&!user.onboarded&&location.pathname!=='/onboarding')return <Navigate replace to={'/onboarding'+(bookingReturn(location.pathname)?'?next='+encodeURIComponent(location.pathname+location.search):'')}/>
 if(user?.onboarded&&location.pathname==='/onboarding')return <Navigate replace to={bookingReturn(new URLSearchParams(location.search).get('next'))||'/home'}/>
 return user?children:<Navigate replace to={'/login?next='+encodeURIComponent(location.pathname+location.search)+(expired?'&expired=1':'')}/>
}
function Scroll() {
 const {pathname,hash}=useLocation()
 useEffect(()=>{
  if(hash){document.getElementById(hash.slice(1))?.scrollIntoView();return}
  window.scrollTo({top:0,left:0,behavior:'instant'})
 },[pathname,hash])
 return null
}
const router=createBrowserRouter(createRoutesFromElements(<Route
 errorElement={<main className="wrap page narrow"><img src="/slotin-icon.svg" width="56" height="56" alt="SlotIn"/>
  <Empty title="We couldn't load that page" body="Try refreshing the page." action={<a className="btn btn-primary" href="/">Back to SlotIn</a>}/></main>}
 element={<StateProvider><ThemeProvider><Scroll/><SettingsRuntime/><Suspense fallback={<div className="wrap page"><Skeleton branded/></div>}><Outlet/></Suspense><Toast/></ThemeProvider></StateProvider>}>
 <Route path="/admin/login" element={<AdminRoute login/>}/>
 <Route path="/admin" element={<Navigate replace to="/admin/dashboard"/>}/>
 <Route path="/admin/bookings" element={<Navigate replace to="/admin/dashboard?section=bookings"/>}/>
 <Route path="/admin/:area" element={<AdminRoute/>}/>
 <Route element={<Layout/>}>
  <Route index element={<Landing/>}/>
  <Route path="explore" element={<Explore/>}/>
  <Route path="matches/:id" element={<MatchDetails/>}/>
  <Route path="venues" element={<Venues/>}/>
  <Route path="venues/:id" element={<VenueDetails/>}/>
  <Route path="booking" element={<Booking/>}/>
  <Route path="booking/mine" element={<Guard><MyBookings/></Guard>}/>
  <Route path="booking/:id" element={<FacilityBooking/>}/>
  <Route path="access-denied" element={<div className="wrap page narrow"><Empty title="Access denied" body="Your account cannot access this page." action={<Link className="btn btn-primary" to="/">Back to home</Link>}/></div>}/>
  <Route path="account-restricted" element={<AccountRestricted/>}/>
  <Route path="login" element={<AuthPage key="login" kind="login"/>}/>
  <Route path="register" element={<AuthPage key="register" kind="register"/>}/>
  <Route path="forgot-password" element={<AuthPage key="forgot" kind="forgot"/>}/>
  <Route path="verify-email" element={<AuthPage key="verify" kind="verify"/>}/>
  <Route path="reset-password" element={<AuthPage key="reset" kind="reset"/>}/>
  <Route path="about" element={<AboutPage/>}/>
  <Route path="contact" element={<ContactPage/>}/>
  <Route path="privacy" element={<Navigate replace to="/privacy-policy"/>}/>
  <Route path="privacy-policy" element={<LegalPage kind="privacy"/>}/>
  <Route path="terms" element={<LegalPage kind="terms"/>}/>
  <Route path="onboarding" element={<Guard><ProfileEdit wizard/></Guard>}/>
  <Route path="home" element={<Guard><HomePage/></Guard>}/>
  <Route path="host-match" element={<Guard><HostPage/></Guard>}/>
  <Route path="my-matches" element={<Guard><MyMatches/></Guard>}/>
  <Route path="matches/:id/manage" element={<Guard><ManageMatch/></Guard>}/>
  <Route path="matches/:id/chat" element={<Guard><Chat/></Guard>}/>
  <Route path="newcomer-zone" element={<Guard><Newcomer/></Guard>}/>
  <Route path="newcomer-pools/:id" element={<Guard><Newcomer detail/></Guard>}/>
  <Route path="notifications" element={<Guard><Notifications/></Guard>}/>
  <Route path="profile" element={<Guard><ProfilePage/></Guard>}/>
  <Route path="profile/edit" element={<Guard><ProfileEdit/></Guard>}/>
  <Route path="saved" element={<Guard><SavedPage/></Guard>}/>
  <Route path="settings" element={<Guard><Settings/></Guard>}/>
  <Route path="settings/confirm-email" element={<ConfirmEmailChange/>}/>
  <Route path="settings/:section" element={<Guard><Settings/></Guard>}/>
  <Route path="support" element={<SupportRedirect/>}/>
  <Route path="my-reports" element={<Guard><Reports/></Guard>}/>
  <Route path="*" element={<div className="wrap page"><img className="brand-mark" src="/slotin-icon.svg" alt="SlotIn"/><Empty title="Page not found" action={<Link className="btn btn-primary" to="/">Back to home</Link>}/></div>}/>
 </Route>
</Route>))
createRoot(document.getElementById('root')!).render(<><RouterProvider router={router}/><BrandIntro/></>)

function SupportRedirect(){
 const {user,loaded}=useStore()
 return loaded?<Navigate replace to={user?'/settings/help':'/contact'}/>:<div className="wrap page"><Skeleton/></div>
}

