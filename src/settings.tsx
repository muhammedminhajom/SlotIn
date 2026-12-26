import { useEffect, useState } from 'react'
import { Link, Navigate, NavLink, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Accessibility, ArrowLeft, Bell, ChevronRight, CircleHelp, Dribbble, Info, LogOut, MapPin, Search, Settings2, ShieldCheck, ShieldEllipsis, UserRound, UserX, WalletCards, X } from 'lucide-react'
import { api, useData, useStore } from './state'
import { Avatar, ErrorBox } from './ui'
import { Confirm, useSettingsAction } from './settings-controls'
import { AccountSettings, AccountManagement, BlockedSettings, ConfirmEmailChange, SecuritySettings } from './settings-account'
import { AccessibilitySettings, GeneralSettings, LocationSettings, NotificationSettings, PrivacySettings, SportsSettings } from './settings-experience'
import { AboutSettings, HelpSettings } from './settings-help'
import type { Preferences } from './settings-preferences'

const sections=[
 {id:'general',name:'General',title:'General Settings',description:'Customize your SlotIn experience.',icon:Settings2,
  options:[['appearance','Appearance and theme','light dark system colour'],['language','Language','english'],['date-time','Date and time','clock timezone region'],['display','Display preferences','homepage grid list'],['display-layout','Home and layout','compact countdown recommendations']]},
 {id:'account',name:'Account',title:'Account Information',description:'Manage your profile, email address and sign-in methods.',icon:UserRound,
  options:[['profile-picture','Profile picture','avatar upload crop remove'],['personal-information','Personal information','full name username display name phone bio'],['email','Email management','verification resend change'],['connected','Connected accounts','google disconnect']]},
 {id:'security',name:'Security',title:'Password & Security',description:'Review your sign-ins and protect your account.',icon:ShieldCheck,
  options:[['password','Change password','strength passphrase'],['sessions','Active sessions','sign out devices browser'],['activity','Login activity','failed login history'],['security-alerts','Security alerts','new device email password']]},
 {id:'privacy',name:'Privacy',title:'Privacy & Visibility',description:'Choose what other players see and how SlotIn uses your preferences.',icon:ShieldEllipsis,
  options:[['visibility','Profile visibility','private public participants photo'],['sharing','Personal information visibility','city stats sport skill match history online'],['personalization','Personalization','recommendations location'],['personal-data','Personal data','download export correction request policy']]},
 {id:'notifications',name:'Notifications',title:'Notification Preferences',description:'Choose how and when SlotIn keeps you updated.',icon:Bell,
  options:[['channels','Notification channels','in-app email mute push'],['match-notifications','Match notifications','join approved rejected cancelled venue waiting list rescheduled'],['reminders','Match reminders','15 minutes hour day'],['community-notifications','Community and platform','newcomer group chat announcements'],['quiet-hours','Quiet hours','do not disturb timezone'],['manage-notifications','Manage notifications','reset read clear history']]},
 {id:'sports',name:'Sports Preferences',title:'My Sports Preferences',description:'Find games that suit your sports, skill and schedule.',icon:Dribbble,
  options:[['favourites','Favourite sports','levels skill categories'],['availability','Playing availability','days time morning afternoon evening'],['match-preferences','Match preferences','cost free competitive casual newcomer']]},
 {id:'location',name:'Location & Maps',title:'Location & Maps',description:'Set your playing area and how you view nearby venues.',icon:MapPin,
  options:[['location-preferences','Location preferences','city locality radius permission use current location map list'],['saved-locations','Saved playing locations','change add remove'],['venues','Favourite venues','saved playing places']]},
 {id:'accessibility',name:'Accessibility',title:'Accessibility',description:'Adjust the display and controls to make SlotIn easier to use.',icon:Accessibility,
  options:[['text-size','Text size','font small default large'],['accessible-display','Display and navigation','contrast spacing underline focus keyboard targets'],['motion','Motion','reduced animations transitions system']]},
 {id:'blocked-users',name:'Blocked Users',title:'Blocked Users',description:'Manage the players you’ve blocked and report concerns.',icon:UserX,
  options:[['block-list','Blocked players','unblock report search']]},
 {id:'help',name:'Help & Support',title:'How can we help you?',description:'Find answers, contact support or check an existing ticket.',icon:CircleHelp,
  options:[['faq','Frequently asked questions','join host cancel match location newcomer pool'],['contact-support','Contact support','ticket bug screenshot feedback rating'],['safety','Report a safety concern','harassment moderation'],['tickets','My support tickets','status conversation reply']]},
 {id:'about',name:'About SlotIn',title:'About SlotIn',description:'Learn more about SlotIn and the community.',icon:Info,
  options:[['version','Version and legal links','copyright terms guidelines tagline']]},
 {id:'account-management',name:'Account Management',title:'Account Management',description:'Export your information or manage access to your account.',icon:WalletCards,
  options:[['account-data','Download my data','secure export privacy'],['danger-zone','Deactivate or delete account','permanent password confirmation danger zone']]}
] as const

export type SettingsData={
 preferences:Preferences
 profile:{username:string|null;phone:string|null;has_password:boolean;google_linked:boolean}
 pendingEmail:string|null
 emailConfigured:boolean
}

export function Settings(){
 const {section}=useParams()
 const {user,refreshSession}=useStore()
 const location=useLocation()
 const navigate=useNavigate()
 const [search,setSearch]=useState('')
 const [logout,setLogout]=useState(false)
 const action=useSettingsAction()
 const data=useData<SettingsData>('/settings')
 useEffect(()=>{
  window.addEventListener('slotin:settings',data.reload)
  return ()=>window.removeEventListener('slotin:settings',data.reload)
 },[data.reload])
 const current=sections.find(item=>item.id===(section??'general'))
 const clear=()=>setSearch('')
 const terms=search.toLowerCase().trim().split(/\s+/).filter(Boolean)
 const results=sections.flatMap(item=>item.options.map(([id,label,keywords])=>({item,id,label,keywords})))
  .filter(result=>terms.every(term=>`${result.item.name} ${result.label} ${result.keywords}`.toLowerCase().includes(term)))
 const ready=Boolean(data.data)
 useEffect(()=>{
  if(!location.hash||!ready)return
  const target=document.getElementById(location.hash.slice(1))
  if(target){
   target.tabIndex=-1
   target.focus({preventScroll:true})
   target.scrollIntoView({block:'start'})
  }
 },[location.hash,location.pathname,ready])
 if(!current)return <Navigate to="/settings" replace/>
 if(!user)return null
 const logoutButton=<button type="button" className="settings-exit" onClick={()=>setLogout(true)}><LogOut size={19}/> Log out</button>
 const props=data.data
 const active=current.id
 let panel
 if(props){
  switch(active){
   case 'general':panel=<GeneralSettings value={props.preferences.general}/>;break
   case 'account':panel=<AccountSettings data={props} reload={data.reload}/>;break
   case 'security':panel=<SecuritySettings data={props}/>;break
   case 'privacy':panel=<PrivacySettings value={props.preferences.privacy}/>;break
   case 'notifications':panel=<NotificationSettings value={props.preferences.notifications}/>;break
   case 'sports':panel=<SportsSettings value={props.preferences.sports}/>;break
   case 'location':panel=<LocationSettings value={props.preferences.location}/>;break
   case 'accessibility':panel=<AccessibilitySettings value={props.preferences.accessibility}/>;break
   case 'blocked-users':panel=<BlockedSettings/>;break
   case 'help':panel=<HelpSettings/>;break
   case 'about':panel=<AboutSettings/>;break
   case 'account-management':panel=<AccountManagement hasPassword={props.profile.has_password} logout={()=>setLogout(true)}/>
  }
 }
 return <div className={`wrap page settings-page ${section?'settings-detail':'settings-index'}`}>
  <header className="settings-top"><div><Link to="/settings" className="settings-back"><ArrowLeft size={17}/> All settings</Link>
   <h1>Settings</h1></div>
   <div className="settings-search"><label className="search-field"><Search size={19} aria-hidden="true"/>
    <input type="search" aria-label="Search settings" placeholder="Search settings..." value={search} onChange={event=>setSearch(event.target.value)} onKeyDown={event=>{if(event.key==='Escape')clear()}}/>
    {search&&<button type="button" className="icon-button" aria-label="Clear settings search" onClick={clear}><X size={17}/></button>}</label>
    {terms.length>0&&<div className="settings-results surface" aria-label="Settings search results">{results.length?
     results.map(({item,id,label})=><Link key={item.id+id} to={`/settings/${item.id}#${id}`} onClick={clear}><span><strong>{label}</strong><small>{item.name}</small></span><ChevronRight size={17}/></Link>):
     <p role="status">No settings match “{search}”.</p>}</div>}
   </div>
  </header>
  <div className="settings-layout">
   <aside className="settings-sidebar">
    <div className="settings-identity"><Avatar name={user.name} src={user.avatar} size="large"/><div><strong>{user.name}</strong><Link to="/profile">View profile</Link></div></div>
    <nav aria-label="Settings sections">{sections.map(({id,name,icon:Icon})=><NavLink key={id} to={'/settings/'+id}
     className={id===active?'settings-active':undefined} aria-current={id===active?'page':undefined}><Icon size={19} aria-hidden="true"/><span>{name}</span><ChevronRight size={16} aria-hidden="true"/></NavLink>)}</nav>
    {logoutButton}
   </aside>
   <article className="settings-content" aria-labelledby="settings-heading">
    <header className="settings-heading"><span className="settings-section-icon"><current.icon size={24} aria-hidden="true"/></span>
     <div><h2 id="settings-heading">{current.title}</h2><p>{current.description}</p></div></header>
    <ErrorBox message={data.error} retry={data.reload}/>
    {props?<div className="stack settings-panels" key={active}>{panel}</div>:!data.error&&<div role="status" aria-label="Loading settings" className="stack"><div className="skeleton"/><div className="skeleton"/></div>}
   </article>
  </div>
  {logout&&<Confirm title="Are you sure you want to log out?" confirm="Logout" busy={action.busy} error={action.error} onClose={()=>setLogout(false)} onConfirm={()=>void action.run(async()=>{
   await api('/auth/logout','POST',{})
   navigate('/',{replace:true})
   await refreshSession()
  })}/>}
 </div>
}

export { ConfirmEmailChange }
