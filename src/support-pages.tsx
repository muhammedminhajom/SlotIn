import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Compass, Flag, Goal, Handshake, Heart, Mail, MapPin, MessageCircle, Plus, ShieldCheck, Target, Users, Wrench } from 'lucide-react'
import { api, useData, useStore } from './state'
import { ErrorBox, SportIcon, readPicture } from './ui'
import { privacy, revision, terms } from './legal'
import metadata from '../server/public-page-meta.json'

export const supportFallback='supportstolin@gmail.com'
export const categories=['General Enquiry','Account Issues','Technical Support','Match Related Issues','Venue Related Issues','Report a Problem','Feedback and Suggestions','Venue Partnership','Privacy Request','Other']
export function useSupportAddress(){return useData<{support:string}>('/platform').data?.support??supportFallback}

function usePageMeta(page:keyof typeof metadata){
 const {title,description}=metadata[page]
 useEffect(()=>{
  const meta=document.querySelector('meta[name="description"]')
  document.title=`${title} | SlotIn`
  meta?.setAttribute('content',description)
  return ()=>{
   document.title='SlotIn | Find Your Game. Meet Your Team.'
   meta?.setAttribute('content','Find your game and meet your team. Discover local sports matches, venues and welcoming sports communities across Kerala.')
  }
 },[title,description])
}

const features=[
 [Compass,'Discover Matches','Find nearby sports activities that suit your interests and schedule.','/explore'],
 [Plus,'Host Your Game','Organize matches and find the players you need.','/host-match'],
 [MapPin,'Find Sports Venues','Discover nearby turfs, courts and sports facilities.','/venues'],
 [Users,'Meet New Teammates','Connect with people who share your sporting interests.','/explore'],
 [Goal,'Newcomer Friendly','Find beginner-friendly games when moving to a new city.','/newcomer-zone'],
 [ShieldCheck,'Community Support','Get help with safety concerns through reporting and moderation.','/contact']
] as const

export function AboutPage(){
 const {catalog,user}=useStore()
 usePageMeta('about')
 return <div className="wrap page support-page stack">
  <section className="support-hero about-hero"><div><p className="eyebrow">About SlotIn</p><h1>Bringing People Together Through Sports</h1><p>SlotIn is a community-driven sports platform designed to help people discover nearby games, find teammates and build meaningful connections through sports.</p><p>Whether you are new to a city, looking for regular teammates or simply searching for your next game, SlotIn makes it easier to get involved.</p><div className="button-row"><Link className="btn btn-soft" to="/explore">Explore Matches <ArrowRight size={17}/></Link><Link className="btn support-outline" to={user?'/home':'/register'}>Get Started</Link></div></div><img src="/media/newcomers.webp" alt="A group of players meeting at a local sports ground"/></section>
  <section className="surface support-story"><img src="/media/community.webp" alt="Players spending time together at a community game" loading="lazy"/><div className="stack"><p className="eyebrow">Our Story</p><h2>Every Great Game Starts With a Connection</h2><p>Finding enough players for a football match or a badminton partner for the weekend should be simple. Many people want to stay active but struggle to find teammates, suitable venues or games that match their schedule.</p><p>SlotIn brings sports enthusiasts together on one platform. From casual weekend games to regular activities, our goal is to make playing sports easier and more enjoyable for everyone.</p></div></section>
  <section className="two-grid"><article className="surface stack"><Target className="purple"/><h2>Our Mission</h2><p>Make sports more accessible by helping people find games, discover teammates and participate in local sports communities.</p></article><article className="surface stack"><Flag className="purple"/><h2>Our Vision</h2><p>Build a connected sports community where everyone has the opportunity to play, stay active and find their team.</p></article></section>
  <section className="stack"><h2>What We Offer</h2><div className="card-grid">{features.map(([Icon,title,body,path])=><article className="surface stack support-card" key={title}><span className="mini-icon"><Icon aria-hidden="true"/></span><h3><Link to={path}>{title}</Link></h3><p>{body}</p></article>)}</div></section>
  <section className="surface stack"><h2>How SlotIn Works</h2><ol className="support-steps">{['Create Your Account','Choose Your Favourite Sports','Find or Host a Match','Meet Your Team and Play'].map(step=><li key={step}>{step}</li>)}</ol></section>
  <section className="stack"><h2>Our Values</h2><div className="support-four">{[[Heart,'Inclusivity','Welcome players with different backgrounds, skill levels and experience.'],[Users,'Teamwork','Make room for others and help your team enjoy the game.'],[Handshake,'Sportsmanship','Play fairly and show respect before, during and after the match.'],[ShieldCheck,'Trust and Safety','Share accurate details, respect privacy and raise concerns when something feels wrong.']].map(([Item,title,body])=>{const Icon=Item as typeof Heart;return <article className="surface stack" key={String(title)}><Icon className="purple"/><h3>{String(title)}</h3><p>{String(body)}</p></article>})}</div></section>
  <section className="stack"><h2>Supported Sports</h2><div className="support-four">{catalog?.sports.map(sport=><Link key={sport.id} className="surface support-card button-row" to={'/explore?sport='+encodeURIComponent(sport.id)}><SportIcon sport={sport}/>{sport.name}</Link>)}</div>{!catalog&&<p>Loading sports…</p>}{catalog?.sports.length===0&&<p>No active sports are listed yet.</p>}</section>
  <section className="support-hero stack"><h2>Your Next Game Is Waiting</h2><p>Join the SlotIn community and discover new ways to play the sports you love.</p><div className="button-row"><Link className="btn btn-soft" to="/explore">Find a Match</Link><Link className="btn support-outline" to="/host-match">Host a Match</Link></div></section>
 </div>
}

const contactCards=[[MessageCircle,'General Enquiries','Questions about SlotIn and its features.','General Enquiry'],[Wrench,'Technical Support','Help with account access, registration and technical issues.','Technical Support'],[Heart,'Feedback and Suggestions','Share ideas to improve the SlotIn experience.','Feedback and Suggestions'],[MapPin,'Venue Partnerships','Contact us about listing sports facilities.','Venue Partnership']] as const
export function ContactForm({account=false,initialCategory='',initialSubject='',onSubmitted,title='Send us a message'}:{
 account?:boolean;initialCategory?:string;initialSubject?:string;onSubmitted?:()=>void;title?:string
}){
 const {user}=useStore()
 const [values,setValues]=useState({full_name:'',email:'',subject:initialSubject,category:initialCategory,message:'',privacy:false})
 const [errors,setErrors]=useState<Record<string,string>>({})
 const [ticket,setTicket]=useState('')
 const [working,setWorking]=useState(false)
 const [failure,setFailure]=useState('')
 const submitting=useRef(false)
 const name=user?.full_name||user?.name
 const email=user?.email
 useEffect(()=>{setValues(v=>({...v,full_name:v.full_name||name||'',email:v.email||email||''}))},[name,email])
 useEffect(()=>{setValues(v=>({...v,category:initialCategory,subject:initialSubject}));setTicket('')},[initialCategory,initialSubject])
 function change<K extends keyof typeof values>(key:K,value:(typeof values)[K]){
  setValues(v=>({...v,[key]:value}));setErrors(e=>({...e,[key]:''}));setTicket('')
 }
 async function send(event:FormEvent<HTMLFormElement>){
  event.preventDefault()
  if(submitting.current)return
  const form=event.currentTarget
  const invalid:Record<string,string>={}
  if(values.full_name.trim().length<2)invalid.full_name='Enter your full name.'
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim()))invalid.email='Enter a valid email address.'
  if(values.subject.trim().length<3)invalid.subject='Enter a subject of at least 3 characters.'
  if(!values.category)invalid.category='Choose an enquiry category.'
  if(values.message.trim().length<10||values.message.length>2000)invalid.message='Enter between 10 and 2,000 characters.'
  if(!values.privacy)invalid.privacy='Acknowledge the Privacy Policy to continue.'
  setErrors(invalid);setFailure('');setTicket('')
  if(Object.keys(invalid).length){(form.elements.namedItem(Object.keys(invalid)[0]) as HTMLElement)?.focus();return}
  submitting.current=true;setWorking(true)
  try{
   const submitted=new FormData(form)
   const file=submitted.get('screenshot')
   const screenshot=file instanceof File&&file.size?await readPicture(file):undefined
   const rating=submitted.get('rating')
   const feedbackArea=submitted.get('feedbackArea')
   if(account&&values.category==='Feedback and Suggestions'&&(!rating||!feedbackArea))throw new Error('Choose a feedback category and rating.')
   const result=await api<{ticket:string}>('/contact','POST',{...values,email:values.email.trim(),website:submitted.get('website'),
    ...(screenshot?{screenshot}:{}),...(rating?{rating:Number(rating)}:{}),...(feedbackArea?{feedbackArea}:{})})
   setTicket(result.ticket);setValues(v=>({...v,subject:initialSubject,category:initialCategory,message:'',privacy:false}))
   const attachment=form.elements.namedItem('screenshot') as HTMLInputElement|null
   if(attachment)attachment.value=''
   onSubmitted?.()
  }catch(error){setFailure((error as Error).message)}finally{submitting.current=false;setWorking(false)}
 }
 const fieldError=(key:string)=>errors[key]?<small id={'error-'+key} className="field-error">{errors[key]}</small>:null
 const a11y=(key:string)=>({'aria-invalid':Boolean(errors[key]),'aria-describedby':errors[key]?'error-'+key:undefined})
 return <form id="contact-form" className={`form-stack ${account?'':'surface'}`} noValidate onSubmit={send} aria-busy={working}><h3>{title}</h3><p>Fields marked * are required.</p>
   <label>Full Name *<input required name="full_name" autoComplete="name" maxLength={80} value={values.full_name} onChange={e=>change('full_name',e.target.value)} {...a11y('full_name')}/>{fieldError('full_name')}</label>
   <label>Email Address *<input required name="email" autoComplete="email" type="email" maxLength={254} value={values.email} onChange={e=>change('email',e.target.value)} {...a11y('email')}/>{fieldError('email')}</label>
   <label>Subject *<input required name="subject" maxLength={120} value={values.subject} onChange={e=>change('subject',e.target.value)} {...a11y('subject')}/>{fieldError('subject')}</label>
   <label>Enquiry Category *<select required name="category" value={values.category} onChange={e=>change('category',e.target.value)} {...a11y('category')}><option value="">Choose a category</option>{categories.map(category=><option key={category}>{category}</option>)}</select>{fieldError('category')}</label>
   <label>Message *<textarea required name="message" rows={7} minLength={10} maxLength={2000} value={values.message} onChange={e=>change('message',e.target.value)} {...a11y('message')} aria-describedby={errors.message?'message-length error-message':'message-length'}/><small id="message-length">{values.message.length} / 2,000 characters</small>{fieldError('message')}</label>
   {account&&values.category==='Feedback and Suggestions'&&<div className="settings-fields">
    <label>Feedback category<select name="feedbackArea" defaultValue="" required><option value="">Choose a category</option>
     {['Match discovery','Hosting','Venues and maps','Account and settings','Other'].map(area=><option key={area}>{area}</option>)}</select></label>
    <label>Rating<select name="rating" defaultValue="" required><option value="">Choose a rating</option>{[1,2,3,4,5].map(rating=><option key={rating}>{rating}</option>)}</select></label>
   </div>}
   {account&&<label>Screenshot (optional)<input name="screenshot" type="file" accept="image/png,image/jpeg,image/webp"/><small>PNG, JPEG or WebP, up to 800 KB.</small></label>}
   <div className="contact-trap" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off"/></label></div>
   <label className="check"><input type="checkbox" name="privacy" required checked={values.privacy} onChange={e=>change('privacy',e.target.checked)} {...a11y('privacy')}/><span>I acknowledge the <Link className="text-link" to="/privacy-policy" target="_blank" rel="noopener noreferrer">Privacy Policy</Link>. *</span></label>{fieldError('privacy')}
   <ErrorBox message={failure}/>{ticket&&<p className="success support-reference" role="status">Your enquiry was saved. Keep reference <strong>{ticket}</strong> for follow-up.</p>}
   <button type="submit" className="btn btn-primary" disabled={working}>{working?<><span className="support-spinner"/> Sending…</>:account?'Submit ticket':'Send Message'}</button>
  </form>
}

export function ContactPage(){
 usePageMeta('contact')
 const {user}=useStore()
 const address=useSupportAddress()
 const [category,setCategory]=useState('')
 return <div className="wrap page support-page stack"><section className="support-hero stack"><h1>Get in Touch</h1><p>Have a question, suggestion or need help with SlotIn? We would love to hear from you.</p></section>
  <div className="contact-layout"><aside className="stack" aria-label="Contact options"><section className="surface stack"><Mail className="purple"/><h2>Email Support</h2><a className="text-link" href={'mailto:'+address}>{address}</a>{user&&<Link className="text-link" to="/my-reports">Submit or track a moderation report</Link>}</section>{contactCards.map(([Icon,title,body,key])=><section className="surface stack" key={title}><Icon className="purple"/><h3><a href="#contact-form" onClick={()=>setCategory(key)}>{title}</a></h3><p>{body}</p></section>)}</aside>
  <ContactForm initialCategory={category}/></div></div>
}

export function LegalPage({kind}:{kind:'privacy'|'terms'}){
 const isPrivacy=kind==='privacy'
 const title=isPrivacy?'Privacy Policy':'Terms and Conditions'
 const sections=isPrivacy?privacy:terms
 const address=useSupportAddress()
 usePageMeta(isPrivacy?'privacy-policy':'terms')
 const toc=<ol>{sections.map(([heading],i)=><li key={heading}><a href={'#section-'+(i+1)}>{heading}</a></li>)}</ol>
 return <div id="legal-top" className="wrap page support-page stack"><header className="support-hero stack"><h1>{title}</h1><p>Last updated <time dateTime={revision}>25 December 2026</time></p>{isPrivacy&&<p>Learn what information SlotIn uses to run the service and how to manage your privacy.</p>}</header>
  <p className="surface">Draft for owner and legal review before production publication.</p>
  <div className="legal-layout"><nav className="surface legal-desktop" aria-label="Table of contents"><h2>Contents</h2>{toc}</nav><details className="surface legal-mobile"><summary>Contents</summary>{toc}</details>
   <article className="surface legal-document">{sections.map(([heading,body],i)=><section id={'section-'+(i+1)} key={heading}><h2>{i+1}. {heading}</h2><p>{body}</p></section>)}<a className="text-link" href={'mailto:'+address}>{address}</a><div className="button-row spaced"><a href="#legal-top" className="btn btn-outline">Back to top ↑</a></div></article>
  </div>
 </div>
}
