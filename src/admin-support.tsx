import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, useData, useStore } from './state'
import { categories } from './support-pages'
import { dateText } from './model'
import { ErrorBox, Skeleton } from './ui'

const statuses=['New','Open','In Progress','Resolved','Closed']
const priorities=['Low','Normal','High','Urgent']
type Ticket={id:string;ticket_number:string;full_name:string;email:string;category:string;subject:string;message:string;created_at:string;status:string;priority:string;assigned_to:string|null;screenshot?:string|null}
type Detail={item:Ticket;replies:{id:string;message:string;sender:string|null;created_at:string;delivery:string|null}[];delivery:{kind:string;status:string}[]}
type Inbox={items:Ticket[];more:boolean;summary:{total:number;new:number;progress:number;resolved:number}}
const path='/admin/support'
const deliveryLabels:Record<string,string>={pending:'Queued',sending:'Sending',sent:'Accepted by SMTP relay',failed:'Failed',uncertain:'Delivery unconfirmed',skipped:'Skipped'}

export function useSupportCount(enabled:boolean){
 const {data,reload}=useData<{unread:number}>(enabled?path+'/count':null)
 useEffect(()=>{
  if(!enabled)return
  const timer=window.setInterval(reload,20000)
  window.addEventListener('slotin:support',reload)
  return ()=>{window.clearInterval(timer);window.removeEventListener('slotin:support',reload)}
 },[enabled,reload])
 return data?.unread??0
}

export function AdminSupport({query}:{query:string}){
 const [params,setParams]=useSearchParams()
 const id=params.get('ticket')
 const [filters,setFilters]=useState('')
 const [page,setPage]=useState(1)
 const search=new URLSearchParams(filters)
 if(query.trim())search.set('q',query.trim())
 search.set('page',String(page))
 const inbox=useData<Inbox>(path+'?'+search)
 useEffect(()=>{setPage(1)},[query])
 function filter(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  const form=new FormData(event.currentTarget)
  const updated=new URLSearchParams()
  for(const [key,value] of form)if(value)updated.set(key,String(value))
  setFilters(updated.toString());setPage(1)
 }
 if(id)return <TicketDetail key={id} id={id} back={()=>{setParams({});inbox.reload()}}/>
 return <div className="stack">
  {inbox.data&&<div className="support-four">{([['Total Enquiries','total'],['New Requests','new'],['In Progress','progress'],['Resolved','resolved']] as const).map(([label,key])=><article className="surface stack" key={key}><h2>{label}</h2><strong className="support-count">{inbox.data?.summary[key]}</strong></article>)}</div>}
  <form className="surface venue-filter" onSubmit={filter} onReset={()=>{setFilters('');setPage(1)}}>
   <label>Category<select name="category" defaultValue={search.get('category')??''}><option value="">All categories</option>{categories.map(category=><option key={category}>{category}</option>)}</select></label>
   <label>Status<select name="status" defaultValue={search.get('status')??''}><option value="">All statuses</option>{statuses.map(status=><option key={status}>{status}</option>)}</select></label>
   <label>From (IST)<input type="date" name="from" defaultValue={search.get('from')??''}/></label><label>To (IST)<input type="date" name="to" defaultValue={search.get('to')??''}/></label>
   <div className="button-row"><button className="btn btn-primary">Apply filters</button><button className="btn btn-outline" type="reset">Clear filters</button><button type="button" className="btn btn-outline" onClick={inbox.reload}>Refresh inbox</button></div>
  </form>
  <ErrorBox message={inbox.error}/>{!inbox.data&&!inbox.error&&<Skeleton/>}
  {inbox.data&&<><div className="admin-table support-table" tabIndex={0} aria-label="Support requests"><table><thead><tr>{['Ticket ID','Name','Email','Category','Subject','Date','Status','Actions'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead><tbody>{inbox.data.items.map(item=><tr key={item.id}><td className="support-reference">{item.ticket_number}</td><td>{item.full_name}</td><td>{item.email}</td><td>{item.category}</td><td>{item.subject}</td><td>{dateText(item.created_at)}</td><td>{item.status}</td><td><button className="btn btn-soft btn-small" onClick={()=>setParams({ticket:item.id})}>View enquiry</button></td></tr>)}</tbody></table></div>
   {!inbox.data.items.length&&<p>No matching enquiries.</p>}<div className="button-row"><button className="btn btn-outline" disabled={page===1} onClick={()=>setPage(n=>n-1)}>Previous</button><span>Page {page}</span><button className="btn btn-outline" disabled={!inbox.data.more} onClick={()=>setPage(n=>n+1)}>Next</button></div></>}
 </div>
}

function TicketDetail({id,back}:{id:string;back:()=>void}){
 const {admin,appEmail}=useStore()
 const {data,error,reload}=useData<Detail>(path+'/'+id)
 const [reply,setReply]=useState('')
 const [replyId,setReplyId]=useState(()=>crypto.randomUUID())
 const [working,setWorking]=useState(false)
 const [failure,setFailure]=useState('')
 const [message,setMessage]=useState('')
 const item=data?.item
 useEffect(()=>{
  if(item?.status!=='New')return
  // The conditional update protects a concurrent staff member's explicit change.
  void api(path+'/'+id,'PATCH',{read:true}).then(()=>{reload();window.dispatchEvent(new Event('slotin:support'))}).catch(error=>setFailure(error.message))
 },[item?.status,id,reload])
 async function save(method:string,input:unknown){
  setWorking(true);setFailure('');setMessage('')
  try{
   await api(path+'/'+id+(method==='POST'?'/replies':''),method,input)
   if(method==='POST'){setReply('');setReplyId(crypto.randomUUID());setMessage(appEmail?'Reply saved and queued for email.':'Reply saved.')}
   reload();window.dispatchEvent(new Event('slotin:support'))
  }catch(error){setFailure((error as Error).message)}finally{setWorking(false)}
 }
 return <div className="stack"><div className="button-row"><button className="btn btn-outline" onClick={back}>Back to inbox</button><button className="btn btn-outline" onClick={reload}>Refresh ticket</button></div><ErrorBox message={error??failure}/>
  {!item&&!error&&<Skeleton/>}{item&&data&&<><section className="surface stack"><h2>{item.subject}</h2><p className="support-reference">{item.ticket_number} · {dateText(item.created_at)}</p><p>{item.full_name} · <a className="text-link" href={'mailto:'+item.email}>{item.email}</a> · {item.category}</p><p className="support-message">{item.message}</p><p>{item.assigned_to===admin?.id?'Assigned to you':item.assigned_to?'Assigned to another staff member':'Unassigned'}</p>
   <div className="button-row"><label>Status <select aria-label="Ticket status" disabled={working} value={item.status} onChange={e=>void save('PATCH',{status:e.target.value})}>{statuses.map(status=><option key={status}>{status}</option>)}</select></label><label>Priority <select aria-label="Ticket priority" disabled={working} value={item.priority} onChange={e=>void save('PATCH',{priority:e.target.value})}>{priorities.map(level=><option key={level}>{level}</option>)}</select></label><button className="btn btn-outline" disabled={working||item.assigned_to===admin?.id} onClick={()=>void save('PATCH',{assignToMe:true})}>Assign to me</button></div>
   {data.delivery.map(email=><p key={email.kind}>{email.kind==='support_ack'?'Visitor acknowledgement':'Support inbox notification'} · {deliveryLabels[email.status]}</p>)}
  {item.screenshot&&<details><summary>View attached screenshot</summary><img src={item.screenshot} alt="Screenshot attached to the support ticket"/></details>}
  </section><section className="surface stack"><h2>Conversation history</h2>{data.replies.length?data.replies.map(entry=><article className="notice-preview stack" key={entry.id}><strong>{entry.sender??'SlotIn Support'}</strong><small>{dateText(entry.created_at)} · {entry.delivery?deliveryLabels[entry.delivery]:'Delivery status unavailable'}</small><p className="support-message">{entry.message}</p></article>):<p>No replies yet.</p>}
   {item.status==='Closed'?<p>Reopen this ticket to send another reply.</p>:<form className="form-stack" onSubmit={e=>{e.preventDefault();void save('POST',{id:replyId,message:reply.trim()})}}><label>{appEmail?'Reply by email':'Reply'}<textarea required minLength={2} maxLength={4000} rows={6} value={reply} onChange={e=>setReply(e.target.value)}/></label><button className="btn btn-primary" disabled={working||reply.trim().length<2}>{appEmail?'Queue email reply':'Save reply'}</button></form>}
   {message&&<p className="success" role="status">{message}</p>}
  </section></>}
 </div>
}
