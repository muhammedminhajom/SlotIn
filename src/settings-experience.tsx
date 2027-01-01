import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Check, LocateFixed, MapPin, Trash2 } from 'lucide-react'
import { api, useData, useStore } from './state'
import { Empty, ErrorBox, SportIcon } from './ui'
import { ThemeToggle } from './theme'
import { useLocationPoint, VenueMap } from './maps'
import { cityCenters, coordinates, distanceKm } from './maps-sdk'
import { belongs, type Profile } from './model'
import { Choice, Confirm, MultiChoice, SavedForm, SettingsCard, Switch, downloadAccount, settingsChanged, usePreferenceEditor, useSettingsAction } from './settings-controls'
import { displayTimezone, deviceTimezone, preferencesDefaults, type Preferences } from './settings-preferences'

const weekdays=[[1,'Monday'],[2,'Tuesday'],[3,'Wednesday'],[4,'Thursday'],[5,'Friday'],[6,'Saturday'],[7,'Sunday']] as const
const choices=<T extends string>(values:readonly T[])=>values.map(value=>[value,value] as const)
const dayparts=choices(['Early Morning','Morning','Afternoon','Evening','Night'])

export function GeneralSettings({value}:{value:Preferences['general']}){
 const editor=usePreferenceEditor('general',value)
 const general={language:value.language,clock:value.clock,date:value.date,automaticTimezone:value.automaticTimezone,homepage:value.homepage,matchView:value.matchView}
 return <>
  <SettingsCard id="appearance" title="Appearance and theme" description="Choose a theme or follow your device. Changes apply immediately."><ThemeToggle label="Appearance and theme" preview/></SettingsCard>
  <SavedForm initial={general} save={editor.save}>{(draft,set)=><>
   <SettingsCard id="language" title="Language"><Choice label="Display language" value={draft.language} choices={[[ 'en','English' ]]} onChange={()=>set({...draft,language:'en'})}/></SettingsCard>
   <SettingsCard id="date-time" title="Date and time" description={'Current display timezone: '+displayTimezone(draft.automaticTimezone)}>
    <div className="settings-fields"><Choice label="Time format" value={draft.clock} choices={[[ '12','12-hour' ],[ '24','24-hour' ]]} onChange={clock=>set({...draft,clock})}/>
     <Choice label="Date format" value={draft.date} choices={[[ 'text','Sat, 26 Dec' ],[ 'dmy','26/12/2026' ],[ 'iso','2026-12-26' ]]} onChange={date=>set({...draft,date})}/></div>
    <Switch label="Detect timezone automatically" description="Use Asia/Kolkata when this is off." value={draft.automaticTimezone} onChange={automaticTimezone=>set({...draft,automaticTimezone})}/>
   </SettingsCard>
   <SettingsCard id="display" title="Display preferences">
    <div className="settings-fields"><Choice label="Default homepage" value={draft.homepage} choices={[[ '/home','Home' ],[ '/explore','Explore Matches' ],[ '/my-matches','My Matches' ],[ '/venues','Venues' ]]} onChange={homepage=>set({...draft,homepage})}/>
     <Choice label="Default match view" value={draft.matchView} choices={[[ 'grid','Grid' ],[ 'list','List' ]]} onChange={matchView=>set({...draft,matchView})}/></div>
   </SettingsCard>
  </>}</SavedForm>
  <SettingsCard id="display-layout" title="Home and layout">
   <ErrorBox message={editor.error}/>
   <fieldset className="settings-form-fields" disabled={editor.busy}>
    <Switch label="Compact layout" value={editor.value.compact} onChange={compact=>void editor.update({compact})}/>
    <Switch label="Upcoming match countdown" value={editor.value.countdown} onChange={countdown=>void editor.update({countdown})}/>
    <Switch label="Show personalized recommendations" value={editor.value.recommendations} onChange={recommendations=>void editor.update({recommendations})}/>
   </fieldset>
  </SettingsCard>
 </>
}

export function PrivacySettings({value}:{value:Preferences['privacy']}){
 const editor=usePreferenceEditor('privacy',value)
 const action=useSettingsAction()
 const current=editor.value
 return <>
  <ErrorBox message={editor.error}/>
  <fieldset className="settings-form-fields stack" disabled={editor.busy}>
   <SettingsCard id="visibility" title="Profile visibility" description="Choose who can see your display name in match rosters and group chat.">
    <Choice label="Display name visibility" value={current.visibility} choices={[[ 'everyone','Everyone' ],[ 'participants','Match participants only' ],[ 'private','Private' ]]} onChange={visibility=>void editor.update({visibility})}/>
    <Switch label="Show profile picture" value={current.avatar} onChange={avatar=>void editor.update({avatar})}/>
    <p className="settings-note">Phone, email, bio and precise locations stay private.</p>
   </SettingsCard>
   <SettingsCard id="sharing" title="Personal information visibility" description="Share these details only with people in the same match. A private profile hides all of them.">
    {([
     ['city','City'],['sports','Favourite sports'],['skill','Skill levels alongside favourite sports'],
     ['history','Completed match history summary'],['hosted','Hosted match history summary'],['statistics','Player statistics'],['online','Recent online status']
    ] as const).map(([key,label])=><Switch key={key} label={label} value={current[key]} onChange={enabled=>void editor.update({[key]:enabled})}/>)}
   </SettingsCard>
   <SettingsCard id="personalization" title="Personalization">
    <Switch label="Personalized match recommendations" description="Use your sports, levels and availability to rank matches." value={current.personalized} onChange={personalized=>void editor.update({personalized})}/>
    <Switch label="Location-based recommendations" description="Use your selected city and preferred locality to rank matches." value={current.location} onChange={location=>void editor.update({location})}/>
   </SettingsCard>
  </fieldset>
  <SettingsCard id="personal-data" title="Personal data">
   <p>Your browser manages location permission. SlotIn uses essential sign-in cookies.</p>
   <ErrorBox message={action.error}/>
   <div className="button-row">
    <button className="btn btn-outline" disabled={action.busy} onClick={()=>void action.run(downloadAccount)}>Download my account data</button>
    <Link className="btn btn-outline" to="/settings/help?topic=correction#contact-support">Request a correction</Link>
    <Link className="btn btn-outline" to="/settings/help?topic=privacy#contact-support">Submit a privacy request</Link>
    <Link className="text-link" to="/privacy-policy">Privacy Policy</Link>
   </div>
  </SettingsCard>
 </>
}

const matchEvents=[
 ['match_joined','Match joining confirmation'],['match_approved','Match approved'],['match_rejected','Match rejected'],
 ['match_cancelled','Match cancelled'],['match_rescheduled','Match rescheduled or edited'],['venue_changed','Venue changed'],
 ['player_joined','New player joined'],['player_left','Player left'],['waiting_list','Waiting list updates']
] as const
const communityEvents=[
 ['pool_joined','Newcomer pool confirmations'],['pool_assigned','Newcomer group assignments'],['match_message','Match group messages and updates'],['announcements','Admin announcements']
] as const
const reminderOptions=[[15,'15 minutes'],[30,'30 minutes'],[60,'1 hour'],[120,'2 hours'],[1440,'1 day']] as const

export function NotificationSettings({value}:{value:Preferences['notifications']}){
 const editor=usePreferenceEditor('notifications',value)
 const action=useSettingsAction()
 const {refresh,authEmail,appEmail}=useStore()
 const [confirm,setConfirm]=useState<'clear'|'reset'|null>(null)
 const current=editor.value
 const quiet={quiet:value.quiet,start:value.start,end:value.end,days:value.days,timezone:value.timezone}
 function switches(events:ReadonlyArray<readonly [keyof Preferences['notifications'],string]>){
  return events.map(([key,label])=><Switch key={key} label={label} value={Boolean(current[key])} onChange={enabled=>void editor.update({[key]:enabled})}/>)
 }
 return <>
  <ErrorBox message={editor.error}/>
  <fieldset className="settings-form-fields stack" disabled={editor.busy}>
   <SettingsCard id="channels" title="Notification channels" description={authEmail?'Essential verification and reset emails are available independently of your optional preferences.':undefined}>
    {switches([['app','In-app notifications'],['muted','Mute optional notifications']])}
    {appEmail&&switches([['email','Email notifications']])}
   </SettingsCard>
   <SettingsCard id="match-notifications" title="Match notifications">{switches(matchEvents)}</SettingsCard>
   <SettingsCard id="reminders" title="Match reminders" description="Select how far ahead of your match to receive a reminder.">
    <MultiChoice label="Reminder timings" choices={reminderOptions} value={current.reminders} onChange={reminders=>void editor.update({reminders})}/>
   </SettingsCard>
   <SettingsCard id="community-notifications" title="Community and platform">{switches(communityEvents)}</SettingsCard>
  </fieldset>
  <SavedForm key={JSON.stringify(quiet)} initial={quiet} save={editor.save}>{(draft,set)=>
   <SettingsCard id="quiet-hours" title="Quiet hours" description="Optional updates are held until quiet hours end. Reminders for past matches expire.">
    <Switch label="Enable quiet hours" value={draft.quiet} onChange={quiet=>set({...draft,quiet})}/>
    <div className="settings-fields"><label>Start time<input type="time" required value={draft.start} onChange={event=>set({...draft,start:event.target.value})}/></label>
     <label>End time<input type="time" required value={draft.end} onChange={event=>set({...draft,end:event.target.value})}/></label></div>
    <MultiChoice label="Quiet hours start on" choices={weekdays} value={draft.days} onChange={days=>set({...draft,days})}/>
    <Choice label="Quiet hours timezone" value={draft.timezone} choices={choices([...new Set(['Asia/Kolkata',deviceTimezone(),draft.timezone])])} onChange={timezone=>set({...draft,timezone})}/>
   </SettingsCard>
  }</SavedForm>
  <SettingsCard id="manage-notifications" title="Manage notifications">
   <ErrorBox message={!confirm?action.error:undefined}/>
   <div className="button-row">
    <button className="btn btn-outline" disabled={action.busy} onClick={()=>void action.run(async()=>{await api('/notifications/read','POST',{});await refresh()},'Notifications marked as read')}>Mark all as read</button>
    <button className="btn btn-outline" onClick={()=>setConfirm('reset')}>Reset preferences</button>
    <button className="btn btn-danger" onClick={()=>setConfirm('clear')}>Clear history</button>
   </div>
  </SettingsCard>
  {confirm&&<Confirm title={confirm==='clear'?'Clear notification history?':'Reset notification preferences?'} confirm={confirm==='clear'?'Clear history':'Reset preferences'}
   danger={confirm==='clear'} busy={action.busy} error={action.error} onClose={()=>setConfirm(null)} onConfirm={()=>void action.run(async()=>{
    if(confirm==='clear'){await api('/notifications','DELETE');await refresh()}
    else await editor.save(preferencesDefaults.notifications)
    setConfirm(null)
   },confirm==='clear'?'Notification history cleared':'Notification preferences reset')}/>}
 </>
}

export function AccessibilitySettings({value}:{value:Preferences['accessibility']}){
 const editor=usePreferenceEditor('accessibility',value)
 function switches(fields:ReadonlyArray<readonly [Exclude<keyof Preferences['accessibility'],'size'>,string]>){
  return fields.map(([key,label])=><Switch key={key} label={label} value={editor.value[key]} onChange={enabled=>void editor.update({[key]:enabled})}/>)
 }
 return <>
  <ErrorBox message={editor.error}/>
  <fieldset className="settings-form-fields stack" disabled={editor.busy}>
   <SettingsCard id="text-size" title="Text size">
    <Choice label="Website text size" value={editor.value.size} choices={[[ 'small','Small' ],[ 'default','Default' ],[ 'large','Large' ],[ 'extra','Extra Large' ]]} onChange={size=>void editor.update({size})}/>
    <p className="settings-text-preview" aria-live="polite"><strong>Find your game.</strong> Browse local matches, check venues and find people to play with.</p>
   </SettingsCard>
   <SettingsCard id="accessible-display" title="Display and navigation">
    {switches([['contrast','High contrast'],['spacing','Increased text spacing'],['underline','Underline links'],['focus','Enhanced keyboard focus'],['targets','Larger interaction targets']])}
   </SettingsCard>
   <SettingsCard id="motion" title="Motion">{switches([['motion','Reduce animations'],['transitions','Disable unnecessary transitions'],['systemMotion','Respect system reduced-motion settings']])}</SettingsCard>
  </fieldset>
 </>
}

export function SportsSettings({value}:{value:Preferences['sports']}){
 const {catalog,refreshSession}=useStore()
 const profile=useData<Profile>('/profile')
 if(!profile.data||!catalog)return <><ErrorBox message={profile.error} retry={profile.reload}/>{!profile.error&&<div className="skeleton" role="status" aria-label="Loading sports"/>}</>
 const active=new Set(catalog.sports.map(sport=>sport.id))
 const initial={preferences:value,newcomer:profile.data.newcomer,sports:profile.data.sports.filter(sport=>active.has(sport.sport_id)).map(({sport_id,level})=>({sport_id,level}))}
 return <SavedForm initial={initial} save={async draft=>{
  await api('/settings/sports','PUT',draft)
  settingsChanged();void refreshSession().catch(()=>undefined)
 }} message="Sports preferences updated successfully">{(draft,set)=>{
  const change=(patch:Partial<Preferences['sports']>)=>set({...draft,preferences:{...draft.preferences,...patch}})
  return <>
   <SettingsCard id="favourites" title="Favourite sports" description="Select sports from the active SlotIn catalogue and set a level for each.">
    {!catalog.sports.length&&<p>There are no active sports in the catalogue.</p>}
    <div className="settings-sports">{catalog.sports.map(sport=>{
     const selected=draft.sports.find(item=>item.sport_id===sport.id)
     const other=draft.sports.filter(item=>item.sport_id!==sport.id)
     return <div key={sport.id} className={`settings-sport ${selected?'selected':''}`}><button className="settings-sport-button" type="button" aria-pressed={Boolean(selected)}
      onClick={()=>set({...draft,sports:selected?other:[...other,{sport_id:sport.id,level:sport.levels[0]}]})}><SportIcon sport={sport}/><strong>{sport.name}</strong>{selected&&<Check size={17}/>}</button>
      {selected&&<Choice label={sport.name+' skill level'} value={selected.level} choices={choices(sport.levels)} onChange={level=>set({...draft,sports:[...other,{sport_id:sport.id,level}]})}/>}</div>
    })}</div>
   </SettingsCard>
   <SettingsCard id="availability" title="Playing availability">
    <MultiChoice label="Preferred days" choices={weekdays} value={draft.preferences.days} onChange={days=>change({days})}/>
    <MultiChoice label="Preferred times" choices={dayparts} value={draft.preferences.times} onChange={times=>change({times})}/>
   </SettingsCard>
   <SettingsCard id="match-preferences" title="Match preferences">
    <div className="settings-fields">
     <Choice label="Price preference" value={draft.preferences.price} choices={[[ 'both','Free and paid' ],[ 'free','Free matches' ],[ 'paid','Paid matches' ]]} onChange={price=>change({price})}/>
     <label>Preferred maximum cost (₹)<input type="number" min="0" max="100000" step="1" value={draft.preferences.maxCost??''} onChange={event=>change({maxCost:event.target.value===''?null:Number(event.target.value)})}/></label>
     <Choice label="Playing style" value={draft.preferences.style} choices={[[ 'any','Any style' ],[ 'casual','Casual matches' ],[ 'competitive','Competitive matches' ]]} onChange={style=>change({style})}/>
    </div>
    <Switch label="Prioritize beginner-friendly matches" value={draft.preferences.beginner} onChange={beginner=>change({beginner})}/>
    <Switch label="I am new to this city" value={draft.newcomer} onChange={newcomer=>set({...draft,newcomer})}/>
    <Switch label="Show newcomer pools on Home" value={draft.preferences.pools} onChange={pools=>change({pools})}/>
    <Switch label="Prioritize newcomer-friendly matches" value={draft.preferences.newcomer} onChange={newcomer=>change({newcomer})}/>
   </SettingsCard>
  </>
 }}</SavedForm>
}

type SavedLocation={id:string;city_id:string;locality:string;label:string}
export function LocationSettings({value}:{value:Preferences['location']}){
 const {user,catalog,personal,refreshSession,refresh}=useStore()
 const profile=useData<Profile>('/profile')
 const saved=useData<SavedLocation[]>('/settings/locations')
 const location=useLocationPoint()
 const action=useSettingsAction()
 const [label,setLabel]=useState('')
 const [permission,setPermission]=useState('Unknown')
 const [remove,setRemove]=useState<{id:string;label:string;venue?:boolean}|null>(null)
 useEffect(()=>{
  let status:PermissionStatus|undefined
  let active=true
  const change=()=>setPermission(status?.state==='prompt'?'Ask on use':status?.state==='granted'?'Allowed':'Denied')
  void navigator.permissions?.query({name:'geolocation'}).then(result=>{
   if(!active)return
   status=result;change();result.addEventListener('change',change)
  }).catch(()=>undefined)
  return ()=>{active=false;status?.removeEventListener('change',change)}
 },[])
 if(!user||!catalog||!profile.data)return <><ErrorBox message={profile.error} retry={profile.reload}/>{!profile.error&&<div className="skeleton" role="status" aria-label="Loading location settings"/>}</>
 const initial={city_id:user.city_id??'',locality:user.locality,preferred:profile.data.preferred_localities?.[0]??'',preferences:value}
 const cities=catalog.cities
 const nearestCity=location.point&&cities.filter(city=>cityCenters[city.id]).sort((a,b)=>distanceKm(location.point!,cityCenters[a.id])-distanceKm(location.point!,cityCenters[b.id]))[0]
 const favouriteVenues=catalog.venues.filter(venue=>belongs(personal?.favourites,venue.id))
 async function add(event:FormEvent){
  event.preventDefault()
  if(!initial.city_id)return
  await action.run(async()=>{await api('/settings/locations','POST',{label,city_id:initial.city_id,locality:initial.preferred||initial.locality});setLabel('');saved.reload()},'Playing location saved')
 }
 return <>
  <SavedForm initial={initial} save={async draft=>{await api('/settings/location','PUT',draft);settingsChanged();void refreshSession().catch(()=>undefined)}}>{(draft,set)=>{
   const localities=cities.find(city=>city.id===draft.city_id)?.localities??[]
   const options=[['','Any locality'],...choices(localities)] as const
   const change=(patch:Partial<Preferences['location']>)=>set({...draft,preferences:{...draft.preferences,...patch}})
   return <SettingsCard id="location-preferences" title="Location preferences">
    <div className="settings-fields">
     <Choice label="Selected city" value={draft.city_id} choices={[[ '','Select a city' ],...cities.map(city=>[city.id,city.name] as const)]} onChange={city_id=>set({...draft,city_id,locality:'',preferred:''})}/>
     <Choice label="Your locality" value={draft.locality} choices={options} onChange={locality=>set({...draft,locality})}/>
     <Choice label="Preferred playing locality" value={draft.preferred} choices={options} onChange={preferred=>set({...draft,preferred})}/>
     <Choice label="Preferred search radius" value={draft.preferences.radius} choices={[2,5,10,20,50].map(km=>[km,km+' km'])} onChange={radius=>change({radius:Number(radius)})}/>
     <Choice label="Default venue view" value={draft.preferences.view} choices={[[ 'list','List view' ],[ 'map','Map view' ]]} onChange={view=>change({view})}/>
     <Choice label="Map appearance" value={draft.preferences.mapTheme} choices={[[ 'website','Follow website theme' ],[ 'light','Light map' ]]} onChange={mapTheme=>change({mapTheme})}/>
    </div>
    <Switch label="Location-based recommendations" description="Update this preference under Privacy & Visibility." value={user.settings?.privacy?.location!==false}
     onChange={enabled=>void action.run(async()=>{await api('/settings/preferences/privacy','PATCH',{location:enabled});settingsChanged();await refreshSession()},'Preferences updated successfully')}/>
    <div className="button-row"><button className="btn btn-outline" type="button" onClick={location.locate} disabled={location.locating}><LocateFixed size={17}/>{location.locating?'Finding location…':'Use current location'}</button><small>Location permission: {permission}</small></div>
    {location.notice&&<p role="status">{location.notice}</p>}
    {nearestCity&&<div className="button-row"><span>Closest supported city: {nearestCity.name}</span><button type="button" className="btn btn-soft" onClick={()=>set({...draft,city_id:nearestCity.id,locality:'',preferred:''})}>Select {nearestCity.name}</button></div>}
    {location.point&&<VenueMap point={location.point} venues={catalog.venues.filter(venue=>{
     const pin=coordinates(venue)
     return pin&&distanceKm(location.point!,pin)<=draft.preferences.radius
    })}/>}
   </SettingsCard>
  }}</SavedForm>
  <ErrorBox message={action.error}/>
  <SettingsCard id="saved-locations" title="Saved playing locations" description="Save your current preferred area. SlotIn stores the city and locality.">
   <form className="button-row settings-location-form" onSubmit={add}><label>Location label<input required maxLength={60} value={label} onChange={event=>setLabel(event.target.value)}/></label>
    <button className="btn btn-primary" disabled={action.busy||!initial.city_id}>Save playing location</button></form>
   <ErrorBox message={saved.error} retry={saved.reload}/>
   {saved.data?.length===0&&<p>No saved playing locations yet.</p>}
   {saved.data?.map(item=><div key={item.id} className="settings-record"><MapPin size={19}/><span><strong>{item.label}</strong><small>{cities.find(city=>city.id===item.city_id)?.name??item.city_id}{item.locality?' · '+item.locality:''}</small></span>
    <Link className="btn btn-outline btn-small" to={'/explore?'+new URLSearchParams({city:item.city_id,...(item.locality?{locality:item.locality}:{})})}>Find matches</Link>
    <button className="icon-button settings-remove" type="button" aria-label={'Remove '+item.label} onClick={()=>setRemove(item)}><Trash2 size={17}/></button></div>)}
  </SettingsCard>
  <SettingsCard id="venues" title="Favourite venues">
   {favouriteVenues.map(venue=><div className="settings-record" key={venue.id}><MapPin size={19}/><span><Link className="text-link" to={'/venues/'+venue.id}>{venue.name}</Link><small>{venue.locality}</small></span>
    <button className="icon-button settings-remove" aria-label={'Remove '+venue.name+' from favourites'} onClick={()=>setRemove({id:venue.id,label:venue.name,venue:true})}><Trash2 size={17}/></button></div>)}
   {!favouriteVenues.length&&<Empty title="No favourite venues yet" action={<Link className="btn btn-outline" to="/venues">Explore venues</Link>}/>}
  </SettingsCard>
  {remove&&<Confirm title={`Remove ${remove.label}?`} confirm="Remove" danger busy={action.busy} error={action.error} onClose={()=>setRemove(null)} onConfirm={()=>void action.run(async()=>{
   if(remove.venue){await api('/favourites/venue/'+remove.id,'POST',{saved:false});await refresh()}
   else{await api('/settings/locations/'+remove.id,'DELETE');saved.reload()}
   setRemove(null)
  },'Location removed')}/>}
 </>
}
