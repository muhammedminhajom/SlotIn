import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, ChevronDown, Flag, Mail, Search } from 'lucide-react'
import { Brand, Empty, ErrorBox } from './ui'
import { ContactForm, useSupportAddress } from './support-pages'
import { SettingsCard } from './settings-controls'
import { useData, useStore } from './state'
import { dateText, timeText } from './model'
import { version } from '../package.json'

const faq=[
 ['How do I join a match?','Open an upcoming match in Explore. Review the price, venue and rules, then select Join Match. Some full games offer a waiting list.','Explore Matches','/explore'],
 ['How do I host a match?','Open Host a Match, select a listed venue and enter the details. SlotIn reviews the submission before it becomes public.','Host a Match','/host-match'],
 ['How do I cancel a match?','Hosts can open the match from My Matches and cancel it from Manage Match. Players can use Leave Match to release their spot.','My Matches','/my-matches'],
 ['How do I change my location?','Choose a city and locality in Location & Maps. You can use your browser location to find a nearby supported city.','Location & Maps','/settings/location'],
 ['How do I join a newcomer pool?','Open Newcomer Zone and select a pool with available spots. Join the pool to be considered for an assigned match.','Newcomer Zone','/newcomer-zone'],
 ['How do I reset my password?','Request a reset link using the address on your account. The link lets you choose a new password.','Reset password','/forgot-password'],
 ['How do I report a player?','Use Report on a message in match chat or submit a report in My Reports. Include the match or message and any relevant details.','My Reports','/my-reports'],
 ['How do I change notification preferences?','Open Notifications in Settings to manage channels, reminder timings and quiet hours.','Notification Preferences','/settings/notifications'],
 ['How do I delete my account?','Go to the Danger Zone in Account Management. Enter your current password, type DELETE and confirm the final action. Contact support if you need help.','Account Management','/settings/account-management']
] as const

const topics={
 bug:['Technical Support','Technical issue'],
 feedback:['Feedback and Suggestions','SlotIn feedback'],
 privacy:['Privacy Request','Privacy request'],
 correction:['Privacy Request','Correct my account data']
} as const
type Ticket={id:string;ticket_number:string;subject:string;category:string;message:string;created_at:string;status:string;
 replies:{id:string;message:string;created_at:string}[]}

export function HelpSettings(){
 const {authEmail}=useStore()
 const [params]=useSearchParams()
 const [query,setQuery]=useState('')
 const address=useSupportAddress()
 const tickets=useData<Ticket[]>('/contact/mine')
 const topic=params.get('topic')
 const selected=topic&&Object.hasOwn(topics,topic)?topics[topic as keyof typeof topics]:undefined
 const visible=faq.filter(([question,answer,,path])=>(authEmail||path!=='/forgot-password')&&`${question} ${answer}`.toLowerCase().includes(query.trim().toLowerCase()))
 return <>
  <SettingsCard id="faq" title="Frequently asked questions">
   <label className="search-field"><Search size={18}/><input aria-label="Search help" placeholder="Search help..." type="search" value={query} onChange={event=>setQuery(event.target.value)}/></label>
   <div className="settings-faq">{visible.map(([question,answer,link,path])=><details key={question}>
    <summary>{question}<ChevronDown size={17}/></summary><p>{answer}</p><Link className="text-link" to={path}>{link} <ArrowUpRight size={15}/></Link>
   </details>)}</div>
   {!visible.length&&<Empty title="No matching answers" body="Try another search or contact support below."/>}
  </SettingsCard>
  <SettingsCard id="contact-support" title="Contact support">
   <a className="text-link" href={'mailto:'+address}><Mail size={17}/> {address}</a>
   <div className="button-row"><Link className="btn btn-outline" to="/settings/help?topic=bug#contact-support">Report a bug</Link>
    <Link className="btn btn-outline" to="/settings/help?topic=feedback#contact-support">Send feedback</Link></div>
   <ContactForm account initialCategory={selected?.[0]} initialSubject={selected?.[1]} onSubmitted={tickets.reload}
    title={topic==='bug'?'Describe the issue':topic==='feedback'?'Share your feedback':'Send a support ticket'}/>
  </SettingsCard>
  <SettingsCard id="safety" title="Report a safety concern" description="Send details of harassment, misconduct or unsafe behaviour to SlotIn moderators.">
   <Link className="btn btn-outline" to="/my-reports?category=Harassment"><Flag size={17}/> Report a safety concern</Link>
  </SettingsCard>
  <SettingsCard id="tickets" title="My support tickets">
   <ErrorBox message={tickets.error} retry={tickets.reload}/>
   {!tickets.data&&!tickets.error&&<div className="skeleton" role="status" aria-label="Loading support tickets"/>}
   {tickets.data?.length===0&&<Empty title="No support tickets yet"/>}
   <div className="settings-faq">{tickets.data?.map(ticket=><details key={ticket.id}>
    <summary><span><strong>{ticket.subject}</strong><small>{ticket.ticket_number} · {dateText(ticket.created_at)}</small></span><span className="tag">{ticket.status}</span><ChevronDown size={17}/></summary>
    <p className="support-message">{ticket.message}</p>
    <h3>Conversation history</h3>
    {!ticket.replies.length&&<p>No replies yet.</p>}
    {ticket.replies.map(reply=><article className="settings-ticket-reply" key={reply.id}><strong>SlotIn Support</strong><small>{dateText(reply.created_at)} · {timeText(reply.created_at)}</small><p className="support-message">{reply.message}</p></article>)}
   </details>)}</div>
  </SettingsCard>
 </>
}

export function AboutSettings(){
 return <SettingsCard id="version" title="Find Your Game. Meet Your Team.">
  <div className="settings-about"><Brand full/><div><h3>SlotIn</h3><span className="tag">Version {version}</span></div></div>
  <p>Discover local sports matches, find places to play and meet players in your community.</p>
  <div className="settings-about-links">
   {[[ 'About Us','/about' ],[ 'Contact Us','/contact' ],[ 'Privacy Policy','/privacy-policy' ],[ 'Terms and Conditions','/terms' ],
    [ 'Community Guidelines','/terms#section-11' ],[ 'Help Center','/settings/help' ]].map(([label,path])=><Link key={path} className="text-link" to={path}>{label} <ArrowUpRight size={16}/></Link>)}
  </div>
  <small>© {new Date().getFullYear()} SlotIn</small>
 </SettingsCard>
}
