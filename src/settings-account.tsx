import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Camera, Download, Eye, EyeOff, Laptop, Smartphone, Tablet, UserX } from 'lucide-react'
import { api, useData, useStore } from './state'
import { Avatar, Empty, ErrorBox, Modal, readPicture } from './ui'
import { dateText, timeText } from './model'
import { Choice, Confirm, PasswordConfirm, SavedForm, SettingsCard, Switch, downloadAccount, usePreferenceEditor, useSettingsAction } from './settings-controls'
import type { SettingsData } from './settings'

function CropPicture({source,onCrop,onClose}:{source:string;onCrop:(picture:string)=>void;onClose:()=>void}){
 const [zoom,setZoom]=useState(1)
 const [horizontal,setHorizontal]=useState(50)
 const [vertical,setVertical]=useState(50)
 const [image,setImage]=useState<HTMLImageElement>()
 const [error,setError]=useState('')
 const canvas=useRef<HTMLCanvasElement>(null)
 useEffect(()=>{
  const picture=new Image()
  picture.onload=()=>setImage(picture)
  picture.onerror=()=>setError('This image could not be opened.')
  picture.src=source
  return ()=>{picture.onload=null;picture.onerror=null}
 },[source])
 useEffect(()=>{
  const context=canvas.current?.getContext('2d')
  if(!context||!image)return
  const size=Math.min(image.naturalWidth,image.naturalHeight)/zoom
  const x=(image.naturalWidth-size)*horizontal/100
  const y=(image.naturalHeight-size)*vertical/100
  context.fillStyle='#f3efff';context.fillRect(0,0,384,384)
  context.drawImage(image,x,y,size,size,0,0,384,384)
 },[image,zoom,horizontal,vertical])
 return <Modal title="Crop profile picture" onClose={onClose}>
  <div className="form-stack"><canvas className="settings-crop" width={384} height={384} ref={canvas} role="img" aria-label="Preview of the cropped profile picture"/>
   <label>Zoom<input type="range" min="1" max="3" step=".05" value={zoom} onChange={event=>setZoom(Number(event.target.value))}/></label>
   <label>Horizontal position<input type="range" min="0" max="100" value={horizontal} onChange={event=>setHorizontal(Number(event.target.value))}/></label>
   <label>Vertical position<input type="range" min="0" max="100" value={vertical} onChange={event=>setVertical(Number(event.target.value))}/></label>
   <ErrorBox message={error}/><div className="button-row"><button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
    <button type="button" className="btn btn-primary" disabled={!image} onClick={()=>{if(canvas.current)onCrop(canvas.current.toDataURL('image/jpeg',.9))}}>Use cropped picture</button></div>
  </div>
 </Modal>
}

export function AccountSettings({data,reload}:{data:SettingsData;reload:()=>void}){
 const {user,catalog,google,authEmail,refreshSession}=useStore()
 const [params]=useSearchParams()
 const action=useSettingsAction()
 const [imageError,setImageError]=useState('')
 const [crop,setCrop]=useState('')
 const [disconnect,setDisconnect]=useState(false)
 const [verification,setVerification]=useState('')
 if(!user)return null
 const initial={name:user.name,full_name:user.full_name??user.name,username:data.profile.username??'',phone:data.profile.phone??'',
  city_id:user.city_id??'',locality:user.locality,bio:user.bio,avatar:user.avatar}
 async function changeEmail(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  const form=event.currentTarget
  const values=new FormData(form)
  if(await action.run(async()=>{
   await api('/settings/email','POST',{email:values.get('email'),password:values.get('password')})
   setVerification('Check the new inbox for a verification link.');reload()
  }))form.reset()
 }
 return <>
  <SavedForm initial={initial} save={async draft=>{
   await api('/settings/profile','PUT',{...draft,username:draft.username||null})
   reload();void refreshSession().catch(()=>undefined)
  }} message="Profile updated successfully">{(draft,set)=><>
   <SettingsCard id="profile-picture" title="Profile picture" description="Choose a PNG, JPEG or WebP under 800 KB.">
    <div className="settings-photo"><Avatar name={draft.name||user.name} src={draft.avatar} size="large"/>
     <label className="btn btn-outline settings-file"><Camera size={18}/>{draft.avatar?'Change picture':'Upload picture'}<input aria-label={draft.avatar?'Change profile picture':'Upload profile picture'} type="file"
      accept="image/png,image/jpeg,image/webp" onChange={async event=>{
       const file=event.currentTarget.files?.[0]
       event.currentTarget.value=''
       if(!file)return
       setImageError('')
       try{setCrop(await readPicture(file)??'')}catch(error){setImageError((error as Error).message)}
      }}/></label>
     {draft.avatar&&<button className="btn btn-outline" type="button" onClick={()=>set({...draft,avatar:null})}>Remove picture</button>}</div>
    <ErrorBox message={imageError}/>
   </SettingsCard>
   <SettingsCard id="personal-information" title="Personal information">
    <div className="settings-fields">
     <label>Full name<input autoComplete="name" required minLength={2} maxLength={80} value={draft.full_name} onChange={event=>set({...draft,full_name:event.target.value})}/></label>
     <label>Display name<input autoComplete="nickname" required minLength={2} maxLength={80} value={draft.name} onChange={event=>set({...draft,name:event.target.value})}/></label>
     <label>Username<input autoComplete="username" pattern="[a-zA-Z0-9_]{3,30}" maxLength={30} value={draft.username} onChange={event=>set({...draft,username:event.target.value})}/><small>3–30 letters, numbers or underscores.</small></label>
     <label>Phone number<input type="tel" autoComplete="tel" maxLength={20} value={draft.phone} onChange={event=>set({...draft,phone:event.target.value})}/></label>
     <Choice label="City" value={draft.city_id} choices={[[ '','Choose a city' ],...(catalog?.cities??[]).map(city=>[city.id,city.name] as const)]} onChange={city_id=>set({...draft,city_id,locality:''})}/>
     <Choice label="Locality" value={draft.locality} choices={[[ '','No locality' ],...(catalog?.cities.find(city=>city.id===draft.city_id)?.localities??[]).map(name=>[name,name] as const)]} onChange={locality=>set({...draft,locality})}/>
    </div>
    <label>Short bio<textarea rows={3} maxLength={400} value={draft.bio} onChange={event=>set({...draft,bio:event.target.value})}/></label>
   </SettingsCard>
   {crop&&<CropPicture source={crop} onClose={()=>setCrop('')} onCrop={avatar=>{set({...draft,avatar});setCrop('')}}/>}
  </>}</SavedForm>
  <SettingsCard id="email" title={authEmail?'Email management':'Sign-in email'}>
   <p><strong>{user.email}</strong> <span className="tag">{user.verified?'Verified':'Unverified'}</span></p>
   {authEmail&&data.pendingEmail&&<p>Waiting for verification at {data.pendingEmail}.</p>}
   {authEmail&&!user.verified&&<button className="btn btn-outline" disabled={action.busy} onClick={()=>void action.run(async()=>{
    await api('/auth/forgot','POST',{email:user.email,purpose:'verify'})
    setVerification('Check your inbox for a verification link.')
   })}>Resend verification email</button>}
   {user.verified&&data.profile.has_password&&data.emailConfigured&&<form className="form-stack" onSubmit={changeEmail}>
    <div className="settings-fields"><label>New email address<input type="email" name="email" autoComplete="email" maxLength={254} required/></label>
     <label>Current password<input type="password" name="password" autoComplete="current-password" maxLength={128} required/></label></div>
    <button className="btn btn-outline" disabled={action.busy}>{data.pendingEmail?'Send another verification link':'Verify new email address'}</button>
   </form>}
   {authEmail&&!data.profile.has_password&&<p><Link className="text-link" to="/forgot-password">Set a password</Link> to verify your identity before changing your email.</p>}
   {!data.emailConfigured&&<p>Email changes are currently unavailable.</p>}
   <ErrorBox message={action.error}/>{verification&&<p role="status">{verification}</p>}
  </SettingsCard>
  <SettingsCard id="connected" title="Connected accounts">
   {params.get('google')==='linked'&&data.profile.google_linked&&<p className="success" role="status">Google is connected.</p>}
   {params.has('google')&&params.get('google')!=='linked'&&<ErrorBox message="Google could not be linked. Select the Google account that uses your SlotIn email."/>}
   <div className="settings-record"><span className="settings-provider" aria-hidden="true">G</span><span><strong>Google</strong><small>{data.profile.google_linked?'Connected':google?'Available':'Google sign-in is unavailable on this deployment'}</small></span>
    {data.profile.google_linked?data.profile.has_password?<button className="btn btn-outline" onClick={()=>setDisconnect(true)}>Disconnect Google</button>:
     authEmail&&<Link to="/forgot-password" className="text-link">Set a password before disconnecting</Link>:
     google&&<a className="btn btn-outline" href="/api/auth/google?link=1">Connect Google</a>}</div>
  </SettingsCard>
  {disconnect&&<PasswordConfirm title="Disconnect Google?" button="Disconnect Google" onClose={()=>setDisconnect(false)}
   submit={async password=>{await api('/settings/google','DELETE',{password});reload();setDisconnect(false)}}><p>You can continue to sign in with your SlotIn password.</p></PasswordConfirm>}
 </>
}

export function ConfirmEmailChange(){
 const {hash}=useLocation()
 const token=new URLSearchParams(hash.slice(1)).get('token')
 const action=useSettingsAction()
 const {refreshSession,loaded,appEmail}=useStore()
 const [complete,setComplete]=useState(false)
 if(!loaded)return null
 if(!appEmail)return <Navigate to="/settings/account" replace/>
 return <div className="wrap page narrow"><SettingsCard title="Confirm your new email">
  <ErrorBox message={action.error}/>
  {complete?<><p role="status">Email updated. Sign in with your new address.</p><Link className="btn btn-primary" to="/login">Sign in</Link></>:
   token?<><p>Confirm this change to activate your new sign-in address. Your existing sessions will end.</p>
    <button className="btn btn-primary" disabled={action.busy} onClick={()=>void action.run(async()=>{
     await api('/settings/email/confirm','POST',{token});setComplete(true)
     history.replaceState(history.state,'',location.pathname);void refreshSession().catch(()=>undefined)
    })}>{action.busy?'Confirming…':'Confirm new email'}</button></>:<p>Open the verification link from your email to continue.</p>}
 </SettingsCard></div>
}

type Session={id:string;device:string|null;browser:string|null;current:boolean;last_active_at:string|null}
type Activity={id:string;device:string|null;browser:string|null;succeeded:boolean;created_at:string}
function deviceLabel(device:string|null,browser:string|null){
 return [device,browser].filter(Boolean).join(' · ')||'Unknown device'
}
function stamp(date:string){
 return dateText(date)+' · '+timeText(date)
}

export function SecuritySettings({data}:{data:SettingsData}){
 const {refreshSession,authEmail,appEmail}=useStore()
 const navigate=useNavigate()
 const action=useSettingsAction()
 const devices=useData<{sessions:Session[];activity:Activity[]}>('/settings/sessions')
 const editor=usePreferenceEditor('notifications',data.preferences.notifications)
 const [show,setShow]=useState(false)
 const [password,setPassword]=useState('')
 const [revoke,setRevoke]=useState<Session|'others'|null>(null)
 const [resetCurrent,setResetCurrent]=useState(false)
 const strength=password.length<10?0:Math.min(4,1+Number(password.length>=14)+Number(password.length>=20)+Number(/[^a-zA-Z]/.test(password)))
 return <>
  <SettingsCard id="password" title="Change password" description="Use at least 10 characters. Updating your password signs you out on all devices.">
   {data.profile.has_password?<form className="form-stack" onSubmit={event=>{
    event.preventDefault()
    const submitted=new FormData(event.currentTarget)
    void action.run(async()=>{
     if(submitted.get('confirm')!==password)throw new Error('Passwords must match.')
     await api('/profile/password','POST',{current:submitted.get('current'),password})
     navigate('/login',{replace:true});await refreshSession()
    },'Password changed successfully')
   }}>
    <label>Current password<input name="current" type={show?'text':'password'} autoComplete="current-password" maxLength={128} required/></label>
    <div className="settings-fields"><label>New password<input name="password" type={show?'text':'password'} autoComplete="new-password" minLength={10} maxLength={128}
     value={password} onChange={event=>setPassword(event.target.value)} required/></label>
     <label>Confirm new password<input name="confirm" type={show?'text':'password'} autoComplete="new-password" minLength={10} maxLength={128} required/></label></div>
    {password&&<div className="settings-strength"><meter min={0} max={4} value={strength} aria-label="Password strength estimate"/><small>{['Too short','Fair','Good','Strong','Strong'][strength]}</small></div>}
    <div className="button-row"><button type="button" className="btn btn-outline" onClick={()=>setShow(!show)}>{show?<EyeOff size={18}/>:<Eye size={18}/>} {show?'Hide passwords':'Show passwords'}</button>
     <button className="btn btn-primary" disabled={action.busy}>Update password</button></div>
    <ErrorBox message={action.error}/>
   </form>:authEmail?<Link className="btn btn-outline" to="/forgot-password">Set a password by email</Link>:<p>Use your connected account to sign in.</p>}
  </SettingsCard>
  <SettingsCard id="sessions" title="Active sessions">
   <ErrorBox message={devices.error} retry={devices.reload}/>
   {!devices.data&&!devices.error&&<div className="skeleton" role="status" aria-label="Loading sessions"/>}
   {devices.data?.sessions.map(session=>{
    const Icon=session.device==='Phone'?Smartphone:session.device==='Tablet'?Tablet:Laptop
    return <div className="settings-record" key={session.id}><Icon size={22}/><span><strong>{deviceLabel(session.device,session.browser)} {session.current&&<small className="tag">Current device</small>}</strong>
     <small>{session.last_active_at?'Last active '+stamp(session.last_active_at):'Last activity unavailable'}</small></span>
     {session.current?<button className="btn btn-outline" onClick={()=>setResetCurrent(true)}>Log out</button>:data.profile.has_password&&<button className="btn btn-outline" onClick={()=>setRevoke(session)}>Log out device</button>}</div>
   })}
   {Boolean(devices.data?.sessions.some(session=>!session.current))&&
    (data.profile.has_password?<button className="btn btn-outline" onClick={()=>setRevoke('others')}>Log out all other devices</button>:authEmail&&<Link to="/forgot-password" className="text-link">Set a password to revoke other sessions</Link>)}
  </SettingsCard>
  <SettingsCard id="activity" title="Login activity">
   {devices.data?.activity.length===0&&<p>There is no recent recorded login activity.</p>}
   {devices.data?.activity.map(entry=><div className="settings-record" key={entry.id}><span><strong>{deviceLabel(entry.device,entry.browser)}</strong><small>{stamp(entry.created_at)}</small></span>
    <span className="tag">{entry.succeeded?'Successful sign-in':'Failed sign-in'}</span></div>)}
  </SettingsCard>
  {appEmail&&<SettingsCard id="security-alerts" title="Security alerts" description="Choose which account alerts SlotIn emails you.">
   <ErrorBox message={editor.error}/>
   <fieldset className="settings-form-fields" disabled={editor.busy}>
    <Switch label="New device sign-in alerts" value={editor.value.new_device} onChange={new_device=>void editor.update({new_device})}/>
    <Switch label="Password change alerts" value={editor.value.password_changed} onChange={password_changed=>void editor.update({password_changed})}/>
    <Switch label="Email change alerts" value={editor.value.email_changed} onChange={email_changed=>void editor.update({email_changed})}/>
   </fieldset>
  </SettingsCard>}
  {revoke&&<PasswordConfirm title={revoke==='others'?'Log out all other devices?':'Log out this device?'} button="Log out" onClose={()=>setRevoke(null)}
   submit={async password=>{await api('/settings/sessions/'+(revoke==='others'?revoke:revoke.id),'DELETE',{password});setRevoke(null);devices.reload()}}/>}
  {resetCurrent&&<Confirm title="Are you sure you want to log out?" confirm="Logout" onClose={()=>setResetCurrent(false)} busy={action.busy} error={action.error} onConfirm={()=>void action.run(async()=>{
   await api('/auth/logout','POST',{});navigate('/',{replace:true});await refreshSession()
  })}/>}
 </>
}

type Block={blocked_id:string;name:string;avatar:string|null;blocked_at:string|null}
export function BlockedSettings(){
 const blocks=useData<Block[]>('/settings/blocks')
 const action=useSettingsAction()
 const [filter,setFilter]=useState('')
 const [unblock,setUnblock]=useState<Block|null>(null)
 const filtered=blocks.data?.filter(item=>item.name.toLowerCase().includes(filter.trim().toLowerCase()))
 return <SettingsCard id="block-list" title="Blocked players">
  <label>Search blocked users<input type="search" value={filter} onChange={event=>setFilter(event.target.value)} placeholder="Search by display name"/></label>
  <ErrorBox message={blocks.error} retry={blocks.reload}/>
  {!blocks.data&&!blocks.error&&<div className="skeleton" role="status" aria-label="Loading blocked users"/>}
  {blocks.data?.length===0&&<div className="empty"><UserX size={28}/><h3>You haven't blocked anyone yet.</h3><p>You can block players from a match group chat.</p></div>}
  {Boolean(blocks.data?.length)&&filtered?.length===0&&<Empty title="No blocked players match your search"/>}
  {filtered?.map(item=><div className="settings-record" key={item.blocked_id}><Avatar src={item.avatar} name={item.name}/><span><strong>{item.name}</strong><small>{item.blocked_at?'Blocked '+dateText(item.blocked_at):'Date blocked unavailable'}</small></span>
   <Link className="text-link" to={'/my-reports?target='+encodeURIComponent('Player '+item.blocked_id)}>Report user</Link>
   <button className="btn btn-outline" onClick={()=>setUnblock(item)}>Unblock</button></div>)}
  {unblock&&<Confirm title={`Unblock ${unblock.name}?`} confirm="Unblock" onClose={()=>setUnblock(null)} busy={action.busy} error={action.error}
   onConfirm={()=>void action.run(async()=>{await api('/blocks/'+unblock.blocked_id,'POST',{block:false});setUnblock(null);blocks.reload()},'Player unblocked')}/>}
 </SettingsCard>
}

export function AccountManagement({hasPassword,logout}:{hasPassword:boolean;logout:()=>void}){
 const action=useSettingsAction()
 const {refreshSession,authEmail}=useStore()
 const navigate=useNavigate()
 const [mode,setMode]=useState<'deactivate'|'delete'|null>(null)
 return <>
  <SettingsCard id="account-data" title="Download my data" description="Export a copy of your account information, preferences and activity.">
   <ErrorBox message={action.error}/>
   <button className="btn btn-outline" disabled={action.busy} onClick={()=>void action.run(downloadAccount)}><Download size={18}/> Download my data</button>
  </SettingsCard>
  <SettingsCard id="danger-zone" title="Danger Zone">
   <div className="settings-account-action"><div><h3>Temporarily deactivate account</h3><p>Hide your profile and end all sessions. Leave upcoming matches, waiting lists and pools first. Sign in with your password to reactivate.</p></div>
    {hasPassword&&<button className="btn btn-outline" onClick={()=>setMode('deactivate')}>Deactivate</button>}</div>
   <div className="settings-account-action"><div><h3>Delete account</h3><p>Remove your account and preferences. Upcoming matches you host will be cancelled. Listing history and support correspondence may be retained.</p></div>
    {hasPassword&&<button className="btn btn-danger" onClick={()=>setMode('delete')}>Delete account</button>}</div>
   {!hasPassword&&<p>{authEmail&&<><Link className="text-link" to="/forgot-password">Set an account password</Link> to confirm these actions, or </>}<Link className="text-link" to="/settings/help?topic=privacy#contact-support">Contact support</Link> for help.</p>}
  </SettingsCard>
  <SettingsCard title="Log out"><button className="btn btn-outline" onClick={logout}>Log out of this device</button></SettingsCard>
  {mode&&<PasswordConfirm title={mode==='delete'?'Delete your account?':'Deactivate your account?'} button={mode==='delete'?'Permanently delete account':'Deactivate account'}
   deleteAccount={mode==='delete'} danger={mode==='delete'} onClose={()=>setMode(null)} submit={async(password,confirmation)=>{
    if(mode==='delete')await api('/profile','DELETE',{password,confirmed:true,confirmation})
    else await api('/settings/deactivate','POST',{password,confirmed:true})
    navigate(mode==='delete'?'/':'/login?deactivated=1',{replace:true});await refreshSession()
   }}><p>{mode==='delete'?'This permanently deletes your account and cancels upcoming matches you host.':'Your profile stays hidden until you confirm reactivation when signing in.'}</p></PasswordConfirm>}
 </>
}
