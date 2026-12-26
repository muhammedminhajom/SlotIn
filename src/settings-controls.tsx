import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useBeforeUnload, useBlocker } from 'react-router-dom'
import { useCallback } from 'react'
import { api, useStore } from './state'
import { ErrorBox, Modal } from './ui'
import type { Preferences } from './settings-preferences'

export function settingsChanged(){window.dispatchEvent(new Event('slotin:settings'))}

export function usePreferenceEditor<S extends keyof Preferences>(section:S,initial:Preferences[S]){
 const [value,setValue]=useState(initial)
 const {refreshSession}=useStore()
 const action=useSettingsAction()
 useEffect(()=>setValue(initial),[initial])
 async function save(patch:Partial<Preferences[S]>){
  await api('/settings/preferences/'+section,'PATCH',patch)
  setValue(previous=>({...previous,...patch}))
  settingsChanged()
  void refreshSession().catch(()=>undefined)
 }
 async function update(patch:Partial<Preferences[S]>){
  if(action.busy)return
  const previous=value
  setValue({...value,...patch})
  if(!await action.run(()=>save(patch),'Preferences updated successfully'))setValue(previous)
 }
 return {...action,value,save,update}
}

export function SettingsCard({id,title,description,children}:{id?:string;title:string;description?:string;children:ReactNode}){
 return <section id={id} className="surface settings-card"><header><h2>{title}</h2>{description&&<p>{description}</p>}</header>{children}</section>
}

export function Switch({label,description,value,onChange}:{label:string;description?:string;value:boolean;onChange:(value:boolean)=>void}){
 return <label className="settings-switch"><span><strong>{label}</strong>{description&&<small>{description}</small>}</span>
  <input type="checkbox" role="switch" checked={value} onChange={event=>onChange(event.target.checked)}/><span className="settings-track" aria-hidden="true"/>
 </label>
}

export function Choice({label,value,choices,onChange}:{label:string;value:string|number;choices:readonly (readonly [string|number,string])[];onChange:(value:string)=>void}){
 return <label>{label}<select value={value} onChange={event=>onChange(event.target.value)}>{choices.map(([key,name])=><option value={key} key={key}>{name}</option>)}</select></label>
}

export function MultiChoice<T extends string|number>({label,value,choices,onChange}:{label:string;value:readonly T[];choices:readonly (readonly [T,string])[];onChange:(value:T[])=>void}){
 return <fieldset className="settings-options"><legend>{label}</legend><div className="chips">{choices.map(([key,name])=><label key={key} className="settings-option"><input type="checkbox" checked={value.includes(key)}
  onChange={event=>onChange(event.target.checked?[...value,key]:value.filter(item=>item!==key))}/><span>{name}</span></label>)}</div></fieldset>
}

export function useSettingsAction(){
 const {notify}=useStore()
 const active=useRef(false)
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 async function run<T>(work:()=>Promise<T>,message=''){
  if(active.current)return false
  active.current=true
  setBusy(true);setError('')
  try{
   await work()
   if(message)notify(message)
   return true
  }catch(cause){setError((cause as Error).message);return false}
  finally{active.current=false;setBusy(false)}
 }
 return {run,busy,error}
}

export function SavedForm<T>({initial,save,children,message='Settings saved successfully'}:{
 initial:T;save:(data:T)=>Promise<unknown>;children:(data:T,set:(data:T)=>void,busy:boolean)=>ReactNode;message?:string
}){
 const [original,setOriginal]=useState(initial)
 const [draft,setDraft]=useState(initial)
 const [discard,setDiscard]=useState(false)
 const action=useSettingsAction()
 const dirty=JSON.stringify(draft)!==JSON.stringify(original)
 const blocker=useBlocker(dirty||action.busy)
 useBeforeUnload(useCallback(event=>{
  if(dirty||action.busy){event.preventDefault();event.returnValue=''}
 },[dirty,action.busy]))
 useEffect(()=>{
  if(blocker.state==='blocked'&&!dirty&&!action.busy)blocker.proceed()
 },[blocker,dirty,action.busy])
 async function submit(event:FormEvent){
  event.preventDefault()
  if(dirty&&await action.run(()=>save(draft),message))setOriginal(draft)
 }
 return <>
  <form className="settings-form stack" onSubmit={submit}>
   <fieldset className="settings-form-fields stack" disabled={action.busy}>{children(draft,setDraft,action.busy)}</fieldset>
   <footer className="settings-save button-row"><ErrorBox message={action.error}/><button type="button" className="btn btn-outline" disabled={!dirty||action.busy} onClick={()=>setDiscard(true)}>Cancel</button><button className="btn btn-primary" disabled={!dirty||action.busy}>{action.busy?'Saving…':'Save changes'}</button></footer>
  </form>
  {(discard||blocker.state==='blocked'&&!action.busy&&dirty)&&<Confirm title="Discard unsaved changes?" confirm="Discard changes" onClose={()=>{setDiscard(false);if(blocker.state==='blocked')blocker.reset()}}
   onConfirm={()=>{setDraft(original);setDiscard(false);if(blocker.state==='blocked')blocker.proceed()}}/>}
 </>
}

export function Confirm({title,confirm,body,onClose,onConfirm,danger=false,busy=false,error}:{
 title:string;confirm:string;body?:ReactNode;onClose:()=>void;onConfirm:()=>void;danger?:boolean;busy?:boolean;error?:string
}){
 return <Modal title={title} onClose={()=>{if(!busy)onClose()}}>
  {body}<ErrorBox message={error}/><div className="button-row spaced"><button className="btn btn-outline" type="button" disabled={busy} onClick={onClose}>Cancel</button>
   <button className={`btn ${danger?'btn-danger':'btn-primary'}`} type="button" disabled={busy} onClick={onConfirm}>{busy?'Please wait…':confirm}</button></div>
 </Modal>
}

export function PasswordConfirm({title,button,children,onClose,submit,danger=false,deleteAccount=false}:{
 title:string;button:string;children?:ReactNode;onClose:()=>void;submit:(password:string,confirmation:string)=>Promise<void>;danger?:boolean;deleteAccount?:boolean
}){
 const action=useSettingsAction()
 const [confirmed,setConfirmed]=useState(false)
 const [confirmation,setConfirmation]=useState('')
 const [password,setPassword]=useState('')
 return <Modal title={confirmed?'Permanently delete your account?':title} onClose={()=>{if(!action.busy)onClose()}}>
  <form className="form-stack" onSubmit={event=>{
   event.preventDefault()
   if(deleteAccount&&!confirmed){setConfirmed(true);return}
   void action.run(()=>submit(password,confirmation))
  }}>
   {confirmed?<p>Your account will be deleted when you confirm this last step.</p>:<>{children}
    <label>Current password<input type="password" autoComplete="current-password" required maxLength={128} value={password} onChange={event=>setPassword(event.target.value)}/></label>
    {deleteAccount&&<label>Type DELETE to confirm<input required value={confirmation} onChange={event=>setConfirmation(event.target.value)} pattern="DELETE" autoComplete="off"/></label>}</>}
   <ErrorBox message={action.error}/><div className="button-row"><button className="btn btn-outline" type="button" disabled={action.busy} onClick={onClose}>Cancel</button>
    <button className={`btn ${danger?'btn-danger':'btn-primary'}`} disabled={action.busy}>{action.busy?'Please wait…':deleteAccount&&!confirmed?'Continue':button}</button></div>
  </form>
 </Modal>
}

export async function downloadAccount(){
 const data=await api('/settings/export')
 const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
 const link=document.createElement('a')
 link.href=url;link.download='slotin-account-data.json';link.click()
 setTimeout(()=>URL.revokeObjectURL(url),1000)
}
