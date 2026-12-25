import { useEffect, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { StateProvider, useStore } from './state'
import { Layout, Landing, Explore, HomePage, InfoPage } from './discovery'
import { AccountRestricted, AuthPage, Notifications, ProfileEdit, ProfilePage, Reports, SavedPage, Settings } from './account'
import { Chat, HostPage, ManageMatch, MatchDetails, MyMatches } from './matches'
import { Newcomer, VenueDetails, Venues } from './community'
import { AdminRoute } from './admin'
import { Empty, ErrorBox, Skeleton, Toast } from './ui'
import '@fontsource/poppins/latin-400.css'
import '@fontsource/poppins/latin-500.css'
import '@fontsource/poppins/latin-600.css'
import '@fontsource/poppins/latin-700.css'
import './style.css'

function Guard({children}:{children:ReactNode}) {
 const {user,loaded,restricted,expired,authError,refreshSession}=useStore()
 const location=useLocation()
 if(!loaded)return <div className="wrap page"><Skeleton/></div>
 if(!user&&authError)return <div className="wrap page narrow"><ErrorBox message={authError} retry={()=>void refreshSession().catch(()=>undefined)}/></div>
 if(restricted)return <Navigate replace to="/account-restricted"/>
 if(user&&!user.onboarded&&location.pathname!=='/onboarding')return <Navigate replace to="/onboarding"/>
 if(user?.onboarded&&location.pathname==='/onboarding')return <Navigate replace to="/home"/>
 return user?children:<Navigate replace to={'/login?next='+encodeURIComponent(location.pathname+location.search)+(expired?'&expired=1':'')}/>
}
function Scroll() {
 const {pathname}=useLocation()
 useEffect(()=>{window.scrollTo(0,0)},[pathname])
 return null
}
createRoot(document.getElementById('root')!).render(<BrowserRouter><StateProvider><Scroll/><Routes>
 <Route path="/admin/login" element={<AdminRoute login/>}/>
 <Route path="/admin" element={<Navigate replace to="/admin/dashboard"/>}/>
 <Route path="/admin/:area" element={<AdminRoute/>}/>
 <Route element={<Layout/>}>
  <Route index element={<Landing/>}/>
  <Route path="explore" element={<Explore/>}/>
  <Route path="matches/:id" element={<MatchDetails/>}/>
  <Route path="venues" element={<Venues/>}/>
  <Route path="venues/:id" element={<VenueDetails/>}/>
  <Route path="access-denied" element={<div className="wrap page narrow"><Empty title="Access denied" body="Your account cannot access this page." action={<Link className="btn btn-primary" to="/">Back to home</Link>}/></div>}/>
  <Route path="account-restricted" element={<AccountRestricted/>}/>
  <Route path="login" element={<AuthPage key="login" kind="login"/>}/>
  <Route path="register" element={<AuthPage key="register" kind="register"/>}/>
  <Route path="forgot-password" element={<AuthPage key="forgot" kind="forgot"/>}/>
  <Route path="verify-email" element={<AuthPage key="verify" kind="verify"/>}/>
  <Route path="reset-password" element={<AuthPage key="reset" kind="reset"/>}/>
  <Route path="about" element={<InfoPage kind="about"/>}/>
  <Route path="contact" element={<InfoPage kind="contact"/>}/>
  <Route path="privacy-policy" element={<InfoPage kind="privacy"/>}/>
  <Route path="terms" element={<InfoPage kind="terms"/>}/>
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
  <Route path="support" element={<Guard><InfoPage kind="support"/></Guard>}/>
  <Route path="my-reports" element={<Guard><Reports/></Guard>}/>
  <Route path="*" element={<div className="wrap page"><Empty title="Page not found" action={<Link className="btn btn-primary" to="/">Back to home</Link>}/></div>}/>
 </Route>
 </Routes><Toast/></StateProvider></BrowserRouter>)

