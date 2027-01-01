import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createServer } from 'node:http'
import test from 'node:test'
import { chromium } from 'playwright'
import { openDatabase } from '../server/db.mjs'
import { createApp } from '../server/app.mjs'
import { mountWebsite } from '../server/website.mjs'
import { buildWebsite } from '../server/build.mjs'
import { provisionFirstAdmin } from '../server/provision-admin.mjs'
import { seedFixtures, fixtureAdmin, fixturePlayer, fixturePassword, testMailbox } from './fixtures.mjs'
import { renderEmail } from '../server/email-templates.mjs'
import { dayKey } from './support.mjs'

const bookingAdminPassword='Browser#7241'

function contrast(first,second){
 const luminance=color=>color.match(/\d+/g).slice(0,3).map(Number)
  .map(channel=>channel/255)
  .map(channel=>channel<=0.04045?channel/12.92:((channel+0.055)/1.055)**2.4)
  .reduce((total,channel,index)=>total+channel*[0.2126,0.7152,0.0722][index],0)
 const levels=[luminance(first),luminance(second)].sort((a,b)=>b-a)
 return (levels[0]+0.05)/(levels[1]+0.05)
}

async function checkTextContrast(locator){
 const colors=await locator.evaluate(element=>{
  const style=getComputedStyle(element)
  return [style.color,style.backgroundColor]
 })
 assert.ok(contrast(...colors)>=4.5,`${locator}: ${colors.join(' on ')}`)
}

test('player and admin flows run in a browser at desktop and mobile widths',async t=>{
 const temp=resolve(tmpdir())
 const directory=await mkdtemp(join(temp,'slotin-browser-'))
 t.after(async()=>{
  if(dirname(resolve(directory))===temp&&directory.startsWith(join(temp,'slotin-browser-')))await rm(directory,{recursive:true,force:true})
 })
 const previousKey=process.env.VITE_GOOGLE_MAPS_API_KEY
 const previousMap=process.env.VITE_GOOGLE_MAPS_MAP_ID
 process.env.VITE_GOOGLE_MAPS_API_KEY='browser-fixture-key'
 process.env.VITE_GOOGLE_MAPS_MAP_ID='browser-fixture-map-id'
 try {await buildWebsite(directory)}
 finally {
  if(previousKey===undefined) delete process.env.VITE_GOOGLE_MAPS_API_KEY
  else process.env.VITE_GOOGLE_MAPS_API_KEY=previousKey
  if(previousMap===undefined) delete process.env.VITE_GOOGLE_MAPS_MAP_ID
  else process.env.VITE_GOOGLE_MAPS_MAP_ID=previousMap
 }
 const db=await openDatabase({dataDir:'memory://'})
 await provisionFirstAdmin(db,'booking-admin',bookingAdminPassword)
 await seedFixtures(db)
 const mailbox=testMailbox()
 await db.query("UPDATE venues SET latitude=8.558,longitude=76.882 WHERE id='greenfield'")
 let app
 const server=createServer((req,res)=>app(req,res)).listen(0,'127.0.0.1')
 await once(server,'listening')
 const origin='http://127.0.0.1:'+server.address().port
 app=createApp(db,{origin,mailer:mailbox.mailer})
 mountWebsite(app,db,origin,{directory})
 async function loginForm(tab,admin=false,identifier=admin?fixtureAdmin:fixturePlayer,password=fixturePassword){
  await tab.getByLabel(admin?'Username or email':'Email',{exact:true}).fill(identifier)
  await tab.getByLabel('Password',{exact:true}).fill(password)
  await tab.getByRole('button',{name:admin?'Sign in to Console':'Log in',exact:true}).click()
 }
 function loginRequest(request,admin=false){
  return request.post(origin+'/api/auth/login',{data:{email:admin?fixtureAdmin:fixturePlayer,password:fixturePassword,admin}})
 }
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await db.close()})
 const edge=process.platform==='win32'&&existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
 const browser=await chromium.launch({headless:true,channel:process.env.PLAYWRIGHT_CHANNEL||(edge?'msedge':undefined)})
 t.after(()=>browser.close())
 const desktop=await browser.newContext({viewport:{width:1440,height:1000}})
 const mobile=await browser.newContext({viewport:{width:320,height:850},isMobile:true,hasTouch:true})
 const consoleErrors=[]
 const track=(page)=>{
  page.on('pageerror',error=>consoleErrors.push(error.message))
  page.on('console',message=>{if(message.type()==='error')consoleErrors.push(message.text())})
  return page
 }
 desktop.setDefaultTimeout(10000)
 mobile.setDefaultTimeout(10000)
 const page=track(await desktop.newPage())
 const phone=track(await mobile.newPage())
 await t.test('book and cancel at 320px with password registration and admin access without email',async()=>{
  let localApp
  const localServer=createServer((req,res)=>localApp(req,res)).listen(0,'127.0.0.1')
  await once(localServer,'listening')
  const origin='http://127.0.0.1:'+localServer.address().port
  localApp=createApp(db,{origin})
  mountWebsite(localApp,db,origin,{directory})
  const staff=await browser.newContext({viewport:{width:1440,height:1000}})
  const player=await browser.newContext({viewport:{width:320,height:850},isMobile:true,hasTouch:true})
  try {
   staff.setDefaultTimeout(10000)
   player.setDefaultTimeout(10000)
   const setup=track(await staff.newPage())
   await setup.goto(origin+'/admin/dashboard?section=bookings')
   await setup.waitForURL('**/admin/login')
   assert.equal((await staff.request.get(origin+'/api/admin/bookings/setup')).status(),401)
   await loginForm(setup,true,'booking-admin',bookingAdminPassword)
   await setup.waitForURL('**/admin/dashboard')
   await setup.getByRole('navigation',{name:'Admin navigation'}).getByRole('link',{name:'Bookings',exact:true}).click()
   await setup.waitForURL('**/admin/dashboard?section=bookings')
   await setup.getByRole('button',{name:'Venue setup',exact:true}).click()
   await setup.getByLabel('Manage venue').selectOption('greenfield')
   await setup.getByLabel('Accept SlotIn bookings').check()
   await setup.getByLabel('Public venue phone').fill('+91 98765 43210')
   await setup.getByRole('button',{name:'Save venue booking settings'}).click()
   await setup.getByText('Changes saved',{exact:true}).waitFor()
   await setup.getByRole('button',{name:'Add facility'}).click()
   const facility=setup.getByRole('dialog',{name:'Add facility'})
   await facility.getByLabel('Facility name').fill('Browser Turf')
   await facility.getByLabel('Facility type').fill('Football turf')
   await facility.getByLabel('Hourly rate (INR)').fill('1200')
   await facility.getByLabel('Football',{exact:true}).check()
   const day=dayKey(Date.now()+3*86400000)
   const weekday=new Intl.DateTimeFormat('en',{weekday:'long',timeZone:'UTC'}).format(new Date(day+'T00:00Z'))
   await facility.getByRole('group',{name:weekday,exact:true}).getByLabel('Open',{exact:true}).check()
   await facility.getByRole('button',{name:'Save facility',exact:true}).click()
   await setup.getByRole('heading',{name:'Browser Turf',exact:true}).waitFor()
   const layout=track(await player.newPage())
   await layout.goto(origin+'/venues/greenfield')
   await layout.getByRole('link',{name:'Book this venue'}).waitFor()
   await layout.getByRole('button',{name:'Toggle navigation'}).click()
   await layout.getByRole('navigation',{name:'More navigation'}).getByRole('link',{name:'Booking',exact:true}).click()
   await layout.getByLabel('Date (IST)',{exact:true}).fill(day)
   await layout.getByRole('button',{name:'Search facilities'}).click()
   await layout.getByRole('link',{name:'View times for Browser Turf'}).click()
   await layout.getByRole('button',{name:'10:00 available'}).click()
   await layout.waitForURL('**/*start=600*')
   await layout.getByLabel('Duration',{exact:true}).selectOption('60')
   await layout.getByText('10:00–11:00 IST',{exact:true}).waitFor()
   await layout.getByRole('button',{name:'Toggle navigation'}).click()
   assert.equal(await layout.getByRole('navigation',{name:'More navigation'}).getByRole('link',{name:'Booking',exact:true}).getAttribute('aria-current'),'page')
   await layout.getByRole('button',{name:'Toggle navigation'}).click()
   await layout.getByRole('navigation',{name:'Mobile navigation',exact:true}).getByRole('link',{name:'Host',exact:true}).waitFor()
   assert.equal(await layout.evaluate(()=>document.documentElement.scrollWidth),320)
   await layout.getByRole('button',{name:'Sign in to book'}).click()
   await layout.waitForURL('**/login?next=*')
   assert.equal(await layout.getByRole('link',{name:/forgot password|resend verification/i}).count(),0)
   await loginForm(layout)
   await layout.getByText('10:00–11:00 IST',{exact:true}).waitFor()
   await layout.getByRole('button',{name:'Confirm booking',exact:true}).click()
   await layout.waitForURL('**/booking/mine?confirmed=*')
   await layout.getByText('Booking confirmed at Greenfield Turf Arena. Pay at the venue.').waitFor()
   await layout.getByRole('link',{name:/directions/i}).first().waitFor()
   assert.equal(await layout.evaluate(()=>document.documentElement.scrollWidth),320)
   await layout.getByRole('button',{name:'Cancel booking',exact:true}).click()
   await layout.getByRole('button',{name:'Confirm cancellation'}).click()
   await layout.getByRole('button',{name:'Cancelled',exact:true}).click()
   await layout.getByText('Cancelled by the player.',{exact:true}).waitFor()
   const onboarding=await browser.newContext()
   try {
    const newcomer=track(await onboarding.newPage())
    const facilityId=await db.query("SELECT id FROM booking_facilities WHERE name='Browser Turf'")
    const selection='/booking/'+facilityId.rows[0].id+'?date='+day+'&start=660&duration=60'
    await newcomer.goto(origin+selection)
    await newcomer.getByRole('button',{name:'Sign in to book'}).click()
    await newcomer.getByRole('link',{name:'Create an account'}).click()
    await newcomer.getByLabel('Full name',{exact:true}).fill('Booking Newcomer')
    await newcomer.getByLabel('Email',{exact:true}).fill('booking-newcomer@example.test')
    await newcomer.getByLabel('City',{exact:true}).selectOption('tvm')
    await newcomer.getByLabel('Password',{exact:true}).fill(fixturePassword)
    await newcomer.getByLabel('Confirm password',{exact:true}).fill(fixturePassword)
    await newcomer.getByRole('checkbox').check()
    await newcomer.getByRole('button',{name:'Create account',exact:true}).click()
    await newcomer.waitForURL('**/onboarding?next=*')
    await newcomer.getByLabel(/^City/).selectOption('tvm')
    await newcomer.getByRole('button',{name:'Continue',exact:true}).click()
    await newcomer.getByRole('button',{name:'Football',exact:true}).click()
    for(const heading of ['Set your skill levels','When do you play?','Are you new to this city?','Complete your profile']){
     await newcomer.getByRole('button',{name:'Continue',exact:true}).click()
     await newcomer.getByRole('heading',{name:heading,exact:true}).waitFor()
    }
    await newcomer.getByRole('button',{name:'Finish profile'}).click()
    await newcomer.waitForURL(origin+selection)
    await newcomer.getByRole('button',{name:'Confirm booking',exact:true}).click()
    await newcomer.waitForURL('**/booking/mine?confirmed=*')
    const session=await (await onboarding.request.get(origin+'/api/auth/session')).json()
    assert.equal(session.user.verified,false)
    assert.equal((await onboarding.request.get(origin+'/api/admin/bookings/setup')).status(),401)
   } finally {await onboarding.close()}
   await setup.getByRole('button',{name:'Reservations',exact:true}).click()
   await setup.getByRole('button',{name:'Record offline reservation',exact:true}).click()
   const offline=setup.getByRole('dialog',{name:'Record offline reservation'})
   await offline.getByLabel('Facility',{exact:true}).selectOption({label:'Greenfield Turf Arena · Browser Turf'})
   await offline.getByLabel('Date (IST)',{exact:true}).fill(day)
   await offline.getByLabel('Available start time (IST)').selectOption('600')
   await offline.getByLabel('Guest name').fill('Walk-in player')
   await offline.getByRole('button',{name:'Save offline reservation'}).click()
   await setup.getByText('Walk-in player',{exact:true}).waitFor()
   const site=track(await staff.newPage())
   await site.goto(origin+'/booking')
   const nav=site.getByRole('navigation',{name:'Main navigation',exact:true})
   await nav.getByRole('link',{name:'Booking',exact:true}).waitFor()
   const links=await nav.getByRole('link').allTextContents()
   assert.equal(links[links.indexOf('Venues')+1],'Booking')
   assert.equal(await nav.getByRole('link',{name:'Booking',exact:true}).getAttribute('aria-current'),'page')
   await setup.getByRole('button',{name:'Log out',exact:true}).click()
   await setup.waitForURL('**/admin/login')
   assert.equal((await staff.request.get(origin+'/api/admin/dashboard')).status(),401)
  } finally {
   await staff.close()
   await player.close()
   localServer.closeAllConnections()
   await new Promise(resolve=>localServer.close(resolve))
  }
 })
 const sitemap=await desktop.request.get(origin+'/sitemap.xml')
 assert.match(await sitemap.text(),new RegExp(origin+'/privacy-policy'))
 assert.doesNotMatch(await sitemap.text(),/\/admin|\/settings/)
 const privatePage=await desktop.request.get(origin+'/admin/login')
 assert.match(privatePage.headers()['x-robots-tag'],/noindex/)
 assert.match(privatePage.headers()['content-security-policy'],/frame-ancestors 'none'/)
 assert.equal((await desktop.request.get(origin+'/missing-page')).status(),404)
 assert.equal((await desktop.request.post(origin+'/api/auth/demo',{data:{admin:true}})).status(),404)
 await page.goto(origin)
 await page.getByRole('heading',{name:'Your Next Game Starts Here.'}).waitFor()
 await page.getByRole('heading',{name:'Football 5-a-side'}).waitFor()
 await page.getByLabel('Select city',{exact:true}).selectOption('tvm')
 await page.getByLabel('Select sport',{exact:true}).selectOption('football')
 await page.getByRole('button',{name:'Search Matches'}).click()
 await page.waitForURL('**/explore?city=tvm&sport=football')
 await page.getByRole('heading',{name:'Football 5-a-side'}).getByRole('link').click()
 await page.getByRole('button',{name:'Join match',exact:true}).click()
 await page.waitForURL('**/login?next=*')
 await page.getByRole('link',{name:'Create an account'}).click()
 await page.getByLabel('Full name').fill('Browser Player')
 await page.getByLabel('Email',{exact:true}).fill('browser-player@example.test')
 await page.getByLabel('City',{exact:true}).selectOption('tvm')
 await page.getByLabel('Password',{exact:true}).fill('BrowserPass!2026')
 await page.getByLabel('Confirm password').fill('BrowserPass!2026')
 await page.getByRole('checkbox').check()
 await page.getByRole('button',{name:'Create account'}).click()
 await page.getByText('Check your inbox for a verification link.').waitFor()
 assert.equal((await page.request.get(origin+'/api/auth/session').then(response=>response.json())).user,null)
 await page.goto(mailbox.link('browser-player@example.test','/verify-email').href)
 await page.getByRole('button',{name:'Verify email',exact:true}).click()
 await page.getByText('Email verified. You can sign in.').waitFor()
 await page.goto(origin+'/login')
 await page.getByLabel('Email',{exact:true}).fill('browser-player@example.test')
 await page.getByLabel('Password',{exact:true}).fill('BrowserPass!2026')
 await page.getByRole('button',{name:'Log in',exact:true}).click()
 await page.waitForURL('**/onboarding')
 await page.getByLabel('Preferred locality').selectOption('Karyavattom')
 await page.getByRole('button',{name:'Continue'}).click()
 await page.getByRole('button',{name:'Football',exact:true}).click()
 await page.getByRole('button',{name:'Continue'}).click()
 await page.getByLabel('Football').selectOption('Beginner')
 await page.getByRole('button',{name:'Continue'}).click()
 await page.getByRole('checkbox',{name:'Evening'}).check()
 await page.getByRole('button',{name:'Continue'}).click()
 await page.getByRole('radio',{name:'Yes, help me find people to play with.'}).check()
 await page.getByRole('button',{name:'Continue'}).click()
 await page.getByRole('button',{name:'Finish profile'}).click()
 await page.waitForURL('**/home')
 await page.goto(origin+'/profile/edit')
 await page.getByLabel('Short bio').fill('I enjoy playing community football.')
 await page.getByRole('button',{name:'Save changes'}).click()
 await page.waitForURL('**/profile')
 await page.getByText('I enjoy playing community football.').waitFor()
 await page.goto(origin+'/matches/football-five')
 await page.getByRole('button',{name:'Join match',exact:true}).click()
 await page.getByRole('dialog').getByRole('button',{name:'Confirm join',exact:true}).click()
 await page.getByText('You’re confirmed for this match.').waitFor()
 await page.reload()
 await page.getByText('You’re confirmed for this match.').waitFor()
 await page.getByRole('link',{name:'Match chat'}).click()
 const hostContext=await browser.newContext()
 const hostPage=track(await hostContext.newPage())
 await hostPage.goto(origin+'/login')
 await loginForm(hostPage)
 await hostPage.waitForURL('**/home')
 await hostPage.goto(origin+'/matches/football-five/chat')
 await hostPage.getByRole('log').waitFor()
 await page.getByRole('textbox',{name:'Message',exact:true}).fill('See you at the venue.')
 await page.getByRole('button',{name:'Send',exact:true}).click()
 await page.getByRole('log').getByText('See you at the venue.').waitFor()
 await hostPage.getByRole('log').getByText('See you at the venue.').waitFor()
 await hostContext.close()
 await page.goto(origin+'/host-match')
 await page.getByLabel('Match title').fill('Browser Test Football')
 await page.getByLabel('Sport',{exact:true}).selectOption('football')
 await page.getByLabel('Description',{exact:true}).fill('A friendly community game for the browser workflow.')
 await page.getByRole('button',{name:'Continue'}).click()
 await page.getByLabel('Listed venue').selectOption('greenfield')
 await page.getByRole('button',{name:'Continue'}).click()
 await page.getByLabel('Match date').fill(dayKey(Date.now()+2*86400000))
 await page.getByLabel('Start time (IST)').fill('17:30')
 await page.getByLabel('End time (IST)').fill('18:30')
 await page.getByRole('button',{name:'Continue'}).click()
 await page.getByRole('button',{name:'Continue'}).click()
 await page.getByRole('button',{name:'Continue'}).click()
 await page.getByRole('button',{name:'Submit for approval'}).click()
 await page.waitForURL('**/manage')
 const hosted=page.url().replace('/manage','')
 await page.getByText('Pending approval',{exact:true}).waitFor()
 const staff=track(await desktop.newPage())
 await staff.goto(origin+'/admin/login')
 assert.equal(await staff.getByRole('button',{name:/demo/i}).count(),0)
 assert.equal(await staff.getByLabel('Username or email',{exact:true}).inputValue(),'')
 await loginForm(staff,true)
 await staff.waitForURL('**/admin/dashboard')
 await staff.getByRole('heading',{name:'Matches by sport'}).waitFor()
 await staff.getByRole('navigation',{name:'Admin navigation'}).getByRole('link',{name:'Matches',exact:true}).click()
 await staff.getByRole('button',{name:/Pending Approval/}).click()
 await staff.getByRole('row').filter({hasText:'Browser Test Football'}).getByRole('button',{name:'Review'}).click()
 await staff.getByRole('button',{name:'Approve match'}).click()
 await staff.getByRole('dialog').waitFor({state:'hidden'})
 const publicMatchResponse=await phone.goto(hosted)
 assert.equal(publicMatchResponse?.status(),200,'An approved match must respond with a public listing.')
 await phone.getByRole('heading',{name:'Browser Test Football'}).waitFor()
 assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth),320)
 await phone.getByRole('navigation',{name:'Mobile navigation'}).getByRole('link',{name:'Explore'}).click()
 await phone.getByRole('button',{name:'Filters'}).click()
 const availableSlots=phone.getByLabel('Available slots')
 await availableSlots.click()
 await phone.waitForURL(url=>url.pathname==='/explore'&&url.searchParams.get('slots')==='1')
 assert.equal(await availableSlots.isChecked(),true)
 await phone.getByRole('button',{name:/Show \d+ matches/}).click()

 await staff.getByRole('navigation',{name:'Admin navigation'}).getByRole('link',{name:'Dashboard',exact:true}).click()
 const confirmed=staff.getByText('Confirmed joins',{exact:true}).locator('..').locator('h2')
 const before=Number(await confirmed.innerText())
 await page.goto(origin+'/notifications')
 await page.getByRole('heading',{name:'Notifications'}).waitFor()
 await phone.goto(origin+'/login')
 await loginForm(phone)
 await phone.waitForURL('**/home')
 await phone.goto(hosted)
 await phone.getByRole('button',{name:'Join match',exact:true}).click()
 await phone.getByRole('dialog').getByRole('button',{name:'Confirm join'}).click()
 await phone.getByText('You’re confirmed for this match.').waitFor()
 await page.getByText('A player joined your match',{exact:true}).waitFor()
 await staff.waitForFunction(value=>[...document.querySelectorAll('.admin-kpis article')].some(item=>item.querySelector('p')?.textContent==='Confirmed joins'&&item.querySelector('h2')?.textContent===String(value)),before+1)
 await phone.getByRole('navigation',{name:'Mobile navigation'}).getByRole('link',{name:'My Matches'}).click()
 const joined=phone.locator('.match-row').filter({hasText:'Browser Test Football'})
 await joined.getByRole('button',{name:'Leave match'}).click()
 await phone.getByRole('dialog').getByRole('button',{name:'Confirm leave'}).click()
 await joined.waitFor({state:'hidden'})
 await page.getByText('A player left your match',{exact:true}).waitFor()
 await staff.waitForFunction(value=>[...document.querySelectorAll('.admin-kpis article')].some(item=>item.querySelector('p')?.textContent==='Confirmed joins'&&item.querySelector('h2')?.textContent===String(value)),before)
 assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth),320)

 const confirmation='a'.repeat(56)
 let redemption
 await phone.route('**/api/auth/redeem',async route=>{
  redemption=route.request().postDataJSON()
  await route.fulfill({json:{ok:true}})
 })
 await phone.goto(origin+'/verify-email#token_hash='+confirmation)
 const verify=phone.getByRole('button',{name:'Verify email',exact:true})
 await verify.waitFor()
 assert.equal(redemption,undefined)
 await verify.click()
 await phone.getByText('Email verified. You can sign in.').waitFor()
 assert.deepEqual(redemption,{token_hash:confirmation,purpose:'verify'})
 assert.equal(new URL(phone.url()).hash,'')

 const email=await mobile.newPage()
 await email.setContent(renderEmail('welcome',{origin,name:'Browser Player',data:{}}).html)
 await email.getByRole('link',{name:'Explore matches'}).waitFor()
 await email.evaluate(()=>document.fonts.ready)
 assert.equal(await email.evaluate(()=>document.documentElement.scrollWidth),320)
 assert.equal(await email.locator('img').evaluate(image=>image.complete&&image.naturalWidth>0),true)
 assert.ok(await email.evaluate(()=>[...document.fonts].some(font=>font.family==='Poppins'&&font.status==='loaded')))

 const guestMobile=await browser.newContext({viewport:{width:320,height:850},isMobile:true,hasTouch:true})
 t.after(()=>guestMobile.close())
 const mapsScript='https://maps.googleapis.com/maps/api/js?*'
 await guestMobile.route(mapsScript,route=>route.abort())
 const visitor=await guestMobile.newPage()
 await visitor.goto(origin+'/')
 await visitor.getByRole('button',{name:'Toggle navigation'}).click()
 await visitor.getByRole('navigation',{name:'More navigation'}).waitFor()
 assert.equal(await visitor.locator('.site-header .theme-toggle').count(),0)
 await visitor.getByRole('button',{name:'Toggle navigation'}).click()
 const footer=visitor.getByRole('navigation',{name:'Footer links'})
 for(const [label,path,heading] of [['About Us','/about','Bringing People Together Through Sports'],['Contact Us','/contact','Get in Touch'],['Privacy Policy','/privacy-policy','Privacy Policy'],['Terms and Conditions','/terms','Terms and Conditions']]){
  await footer.getByRole('link',{name:label,exact:true}).click()
  await visitor.waitForURL(origin+path)
  await visitor.getByRole('heading',{level:1,name:heading}).waitFor()
  assert.equal(await visitor.title(),`${label} | SlotIn`)
  assert.equal(await visitor.evaluate(()=>document.documentElement.scrollWidth),320)
 }
 await visitor.goto(origin+'/privacy')
 await visitor.waitForURL(origin+'/privacy-policy')
 await visitor.locator('.legal-mobile summary').click()
 await visitor.locator('.legal-mobile').getByRole('link',{name:'Children’s Privacy'}).click()
 await visitor.waitForURL('**/privacy-policy#section-12')
 await visitor.goto(origin+'/contact')
 await visitor.getByRole('button',{name:'Send Message'}).click()
 await visitor.getByText('Enter your full name.').waitFor()
 await visitor.getByLabel('Full Name').fill('Browser Visitor')
 await visitor.getByLabel('Email Address').fill('visitor@example.test')
 await visitor.getByLabel('Subject').fill('Browser support enquiry')
 await visitor.getByLabel('Enquiry Category').selectOption('Technical Support')
 await visitor.getByLabel('Message').fill('I need help opening the match schedule.')
 await visitor.getByRole('checkbox').check()
 await visitor.getByRole('button',{name:'Send Message'}).click()
 await visitor.getByRole('status').filter({hasText:'Your enquiry was saved'}).waitFor()
 await staff.getByRole('link',{name:/Support Inbox/}).click()
 await staff.getByRole('row').filter({hasText:'Browser support enquiry'}).getByRole('button',{name:'View enquiry'}).click()
 await staff.getByText('I need help opening the match schedule.').waitFor()
 await staff.getByLabel('Reply',{exact:true}).fill('Thanks for contacting SlotIn.')
 await staff.getByRole('button',{name:'Save reply'}).click()
 await staff.getByText('Reply saved.',{exact:true}).waitFor()

 await visitor.goto(origin+'/venues')
 await visitor.getByRole('button',{name:'Map View',exact:true}).click()
 await visitor.getByText(/Interactive maps are unavailable|Google Maps did not load/).waitFor()
 const venuePicker=visitor.getByLabel('Venue on map or list')
 await venuePicker.selectOption('greenfield')
 const direction=visitor.getByRole('link',{name:'Get Directions',exact:true})
 assert.equal(new URL(await direction.getAttribute('href')).searchParams.get('destination'),'8.558,76.882')
 await visitor.evaluate(()=>Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition:(_success,failure)=>failure({code:1})}}))
 await visitor.getByRole('button',{name:'Use My Location'}).click()
 await visitor.getByText('Location permission was denied.',{exact:false}).waitFor()
 await visitor.evaluate(()=>Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition:success=>success({coords:{latitude:8.558,longitude:76.882}})}}))
 await visitor.getByRole('button',{name:'Use My Location'}).click()
 await visitor.getByRole('heading',{name:'Nearby Matches'}).waitFor()
 await visitor.getByRole('button',{name:'List View',exact:true}).click()
 await visitor.getByText('0.0 km away',{exact:true}).waitFor()

 if(process.env.VITE_GOOGLE_MAPS_API_KEY==='slotin-browser-fixture'){
  let loads=0
  await guestMobile.unroute(mapsScript)
  const mockMaps=route=>{
   loads++
   return route.fulfill({contentType:'application/javascript',body:`
    class FixtureMap {
      constructor(element,options) { this.element=element;this.center=options.center;this.zoom=options.zoom;element.dataset.colorScheme=options.colorScheme; }
      setCenter(point) {this.center=point;} getCenter(){return {toJSON:()=>this.center};} setZoom(zoom) {this.zoom=zoom;} getZoom() { return this.zoom; } fitBounds() {}
      addListener(name, fn) { if(name==='tilesloaded') setTimeout(fn,0); return {remove(){}}; }
    }
    class FixtureMarker {
      constructor({map,content,title,position}) { this.position=position;this.button=document.createElement('button');this.button.type='button';
        this.button.setAttribute('aria-label',title);this.button.append(content);map.element.append(this.button); }
      addListener(event,fn) { const name=event==='dragend'?'dblclick':event;
        const handler=()=>{if(event==='dragend')this.position={lat:8.559,lng:76.883};fn();};
        this.button.addEventListener(name,handler);return {remove:()=>this.button.removeEventListener(name,handler)}; }
      set map(next) { if(!next)this.button.remove(); }
    }
    class FixturePlaces {
      constructor() {const button=document.createElement('button');button.type='button';button.textContent='Choose fixture place';
        button.onclick=()=>{const event=new Event('gmp-select');event.placePrediction={toPlace:()=>({id:'fixture-place-browser',
          displayName:'Browser Fixture Venue',formattedAddress:'Fixture Lane, Thiruvananthapuram',
          location:{toJSON:()=>({lat:8.558,lng:76.882})},addressComponents:[{longText:'Thiruvananthapuram',types:['locality']},{longText:'Karyavattom',types:['sublocality']}],
          fetchFields:async()=>{}})};button.dispatchEvent(event);};return button;}
    }
    window.google={maps:{LatLngBounds:class {extend(){}},importLibrary:async name=>name==='maps'?{Map:FixtureMap}:name==='marker'?{AdvancedMarkerElement:FixtureMarker}:{PlaceAutocompleteElement:FixturePlaces}}};
    window.slotInMapsReady();`})
  }
  await guestMobile.route(mapsScript,mockMaps)
  await visitor.reload()
  assert.equal(loads,0)
  await visitor.getByRole('button',{name:'Map View',exact:true}).click()
  const marker=visitor.locator('.map-canvas button')
  await marker.click()
  await visitor.getByRole('link',{name:'View Venue',exact:true}).waitFor()
  await visitor.getByRole('searchbox',{name:'Search venues'}).fill('no such venue')
  await visitor.getByText('No venues match the selected filters.').waitFor()
  assert.equal(await marker.count(),0)
  await visitor.getByRole('button',{name:'List View',exact:true}).click()
  await visitor.getByRole('button',{name:'Map View',exact:true}).click()
  assert.equal(loads,1)
  await visitor.emulateMedia({colorScheme:'dark'})
  await visitor.locator('.map-canvas[data-color-scheme="DARK"]').waitFor()
  assert.equal(loads,1)

  await desktop.route(mapsScript,mockMaps)
  await staff.goto(origin+'/admin/venues')
  await staff.getByRole('button',{name:'Add Venue'}).click()
  const venueForm=staff.getByRole('dialog')
  await venueForm.getByRole('button',{name:'Search Google Places',exact:true}).click()
  await venueForm.getByText('Choose fixture place',{exact:true}).click()
  await venueForm.getByRole('button',{name:'Venue position'}).dblclick()
  assert.equal(Number(await venueForm.getByLabel('Latitude (optional)').inputValue()),8.559)
  assert.equal(await venueForm.getByLabel('Google Place ID').inputValue(),'fixture-place-browser')
  await venueForm.getByRole('checkbox',{name:/I verified/}).check()
  await venueForm.getByRole('checkbox',{name:'Football',exact:true}).check()
  await venueForm.getByRole('button',{name:'Save venue'}).click()
  await venueForm.waitFor({state:'hidden'})
  const savedVenue=await db.query("SELECT latitude,google_place_id FROM venues WHERE name='Browser Fixture Venue'")
  assert.equal(Number(savedVenue.rows[0].latitude),8.559)
  assert.equal(savedVenue.rows[0].google_place_id,'fixture-place-browser')
 }

 assert.deepEqual(consoleErrors,[])

 await t.test('system preference, cross-tab sync and saved account theme',async()=>{
  const fresh=await browser.newContext({colorScheme:'dark'})
  try {
   const firstTab=await fresh.newPage()
   await firstTab.goto(origin+'/login')
   await firstTab.locator('html[data-theme="dark"]').waitFor()
   const authTheme=firstTab.getByRole('group',{name:'Sign-in and registration theme'})
   assert.equal(await authTheme.getByRole('button',{name:'System Default'}).getAttribute('aria-pressed'),'true')
   const secondTab=await fresh.newPage()
   await secondTab.goto(origin+'/about')
   await authTheme.getByRole('button',{name:'Light Mode'}).click()
   await secondTab.locator('html[data-theme="light"]').waitFor()
   await authTheme.getByRole('button',{name:'System Default'}).click()
   await secondTab.emulateMedia({colorScheme:'light'})
   await secondTab.locator('html[data-theme="light"]').waitFor()
   await secondTab.emulateMedia({colorScheme:'dark'})
   await secondTab.locator('html[data-theme="dark"]').waitFor()

   await page.goto(origin+'/settings')
   const settingsTheme=page.getByRole('group',{name:'Appearance and theme'})
   await settingsTheme.waitFor()
   assert.equal(await page.locator('.site-header .theme-toggle').count(),0)
   assert.deepEqual(await settingsTheme.getByRole('button').allTextContents(),['Light Mode','Dark Mode','System Default'])
   const saved=page.waitForResponse(r=>r.url().endsWith('/api/auth/theme')&&r.request().method()==='PUT')
   await settingsTheme.getByRole('button',{name:'Dark Mode'}).click()
   assert.ok((await saved).ok())
   await page.reload()
   await page.locator('html[data-theme="dark"]').waitFor()
   const session=await fresh.request.post(origin+'/api/auth/login',{data:{email:'browser-player@example.test',password:'BrowserPass!2026'}})
   assert.ok(session.ok())
   await authTheme.getByRole('button',{name:'Light Mode'}).click()
   await firstTab.goto(origin+'/settings')
   await firstTab.locator('html[data-theme="dark"]').waitFor()
   assert.equal(await firstTab.evaluate(()=>localStorage.getItem('slotin.theme')),'dark')
   await firstTab.getByRole('button',{name:'Log out',exact:true}).click()
   await firstTab.getByRole('dialog',{name:'Are you sure you want to log out?'}).getByRole('button',{name:'Logout',exact:true}).click()
   await firstTab.waitForURL(origin+'/')
   await firstTab.locator('html[data-theme="dark"]').waitFor()
  } finally {await fresh.close()}
 })

 await t.test('settings navigation, search, saved changes and mobile detail screens',async()=>{
  await page.goto(origin+'/home')
  await page.getByLabel('Profile menu',{exact:true}).click()
  await page.locator('.settings-profile-dropdown').getByRole('link',{name:'Settings',exact:true}).click()
  await page.getByRole('heading',{name:'General Settings',exact:true}).waitFor()
  const search=page.getByRole('searchbox',{name:'Search settings'})
  await search.fill('username')
  await page.getByRole('link',{name:/Personal information Account/}).click()
  await page.waitForURL('**/settings/account#personal-information')
  await page.getByLabel('Username').fill('browser_player')
  await page.getByRole('navigation',{name:'Settings sections'}).getByRole('link',{name:'Security',exact:true}).click()
  await page.getByRole('dialog',{name:'Discard unsaved changes?'}).getByRole('button',{name:'Cancel',exact:true}).click()
  assert.equal(await page.getByLabel('Username').inputValue(),'browser_player')
  const save=page.waitForResponse(r=>r.url().endsWith('/api/settings/profile')&&r.request().method()==='PUT')
  await page.getByRole('button',{name:'Save changes',exact:true}).click()
  assert.ok((await save).ok())
  await page.getByRole('status').filter({hasText:'Profile updated successfully'}).waitFor()
  await page.reload()
  assert.equal(await page.getByLabel('Username').inputValue(),'browser_player')
  const settingsNav=page.getByRole('navigation',{name:'Settings sections'})
  for(const [label,heading] of [
   ['Security','Password & Security'],['Privacy','Privacy & Visibility'],['Notifications','Notification Preferences'],
   ['Sports Preferences','My Sports Preferences'],['Location & Maps','Location & Maps'],['Accessibility','Accessibility'],
   ['Blocked Users','Blocked Users'],['Help & Support','How can we help you?'],['About SlotIn','About SlotIn'],['Account Management','Account Management']
  ]){
   await settingsNav.getByRole('link',{name:label,exact:true}).click()
   await page.locator('#settings-heading').filter({hasText:heading}).waitFor()
   await page.locator('.settings-card').first().waitFor()
  }
  await page.getByRole('button',{name:'Delete account',exact:true}).click()
  await page.getByRole('dialog',{name:'Delete your account?'}).getByRole('button',{name:'Cancel',exact:true}).click()
  const signedIn=await loginRequest(phone.request)
  assert.ok(signedIn.ok())
  await phone.goto(origin+'/home')
  await phone.getByRole('button',{name:'Toggle navigation'}).click()
  await phone.getByRole('navigation',{name:'More navigation'}).getByRole('link',{name:'Settings',exact:true}).click()
  await phone.getByRole('navigation',{name:'Settings sections'}).getByRole('link',{name:'Accessibility',exact:true}).click()
  await phone.getByRole('heading',{name:'Text size',exact:true}).waitFor()
  assert.equal(await phone.getByRole('navigation',{name:'Settings sections'}).isVisible(),false)
  assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth),320)
  await phone.getByRole('link',{name:'All settings',exact:true}).click()
  await phone.getByRole('navigation',{name:'Settings sections'}).waitFor()
 })

 await t.test('mobile dark-mode venue discovery falls back to manual requests and resumes an approved draft',async()=>{
  const context=await browser.newContext({viewport:{width:320,height:850},isMobile:true,hasTouch:true,colorScheme:'dark'})
  try {
   context.setDefaultTimeout(10000)
   await context.route('**/api/auth/theme',route=>route.fulfill({json:{ok:true}}))
   assert.equal((await loginRequest(context.request)).status(),200)
   assert.equal((await loginRequest(context.request,true)).status(),200)
   const player=await context.newPage()
   await player.addInitScript(()=>localStorage.setItem('slotin.theme','dark'))
   await player.goto(origin+'/host-match')
   await player.getByLabel('Match title').fill('Night training at the new ground')
   await player.getByLabel('Sport',{exact:true}).selectOption('football')
   await player.getByLabel('Description',{exact:true}).fill('A weekly football training match for local players.')
   await player.getByRole('button',{name:'Continue',exact:true}).click()
   await player.getByLabel('City',{exact:true}).selectOption('tvm')
   await player.getByLabel('Locality',{exact:true}).selectOption('Karyavattom')
   await player.getByLabel('Search by venue name or address').fill('greenfield')
   assert.deepEqual(await player.getByLabel('Listed venue').locator('option').allTextContents(),['Select venue','Greenfield Turf Arena'])
   await player.getByLabel('Search by venue name or address').fill('a venue that is not listed')
   await player.getByText('No listed venues match your search.').waitFor()
   await player.getByLabel('Locality',{exact:true}).selectOption('Palayam')
   await player.getByText('No listed venue matches these selections.').waitFor()
   assert.equal(await player.getByLabel('Listed venue').count(),0)
   await player.getByRole('button',{name:'Find a venue on Google Maps'}).click()
   await player.getByLabel('Search Google Maps').fill('football turf')
   await player.getByText(/Google Maps search is unavailable/).waitFor()
   await player.getByRole('button',{name:"Can't find your venue? Request a venue"}).click()
   const form=player.getByRole('dialog')
   await form.getByLabel('Venue name').fill('Palayam Public Sports Ground')
   await form.getByLabel('Full address').fill('20 Sports Ground Road, Palayam')
   await form.getByLabel('Venue description').fill('Public football grounds with a maintained pitch.')
   await form.getByLabel('I confirm this is a public sports venue.').check()
   await player.locator('html[data-theme="dark"]').waitFor()
   assert.equal(await player.evaluate(()=>document.documentElement.scrollWidth),320)
   assert.ok(await form.evaluate(node=>node.scrollWidth<=node.clientWidth))
   await form.getByRole('button',{name:'Submit request and save match draft'}).click()
   await player.waitForURL('**/my-matches?tab=venue-requests')
   await player.getByRole('heading',{name:'Palayam Public Sports Ground'}).waitFor()
   await player.getByRole('heading',{name:'Night training at the new ground'}).waitFor()
   const admin=await context.newPage()
   await admin.goto(origin+'/admin/venues')
   await admin.getByRole('button',{name:/Pending Requests/}).click()
   await admin.getByRole('heading',{name:'Palayam Public Sports Ground'}).waitFor()
   await admin.getByRole('button',{name:'View details',exact:true}).click()
   await admin.getByRole('dialog').getByRole('button',{name:'Approve',exact:true}).click()
   await admin.getByRole('dialog').waitFor({state:'hidden'})
   await player.reload()
   await player.getByRole('link',{name:'Open approved venue'}).waitFor()
   await player.getByRole('link',{name:'Resume match draft'}).click()
   assert.equal(await player.getByLabel('Listed venue').locator('option:checked').textContent(),'Palayam Public Sports Ground')
   await player.getByRole('button',{name:'Continue',exact:true}).click()
   await player.getByLabel('Match date').waitFor()
  } finally {await context.close()}
 })

 await t.test('shared SlotIn logos stay consistent in Light, Dark and System at desktop and 320px',async()=>{
  await Promise.all([1440,320].map(async width=>{
   const context=await browser.newContext({viewport:{width,height:850},colorScheme:'dark',reducedMotion:'reduce'})
   try {
    const signIn=await context.newPage()
    const consolePage=await context.newPage()
    assert.ok((await loginRequest(context.request,true)).ok())
    await Promise.all([signIn.goto(origin+'/login'),consolePage.goto(origin+'/admin/dashboard')])
    const picker=signIn.getByRole('group',{name:'Sign-in and registration theme'})
    const logos=[
     [signIn.locator('.site-header .brand'),width===320?32:37],
     [signIn.locator('.footer .brand'),width===320?32:37],
     [signIn.locator('.auth-form .brand'),100],
     [consolePage.locator('.admin-sidebar .brand'),width===320?30:37]
    ]
    if(width===320)logos.push([signIn.locator('.bottom-nav').getByRole('link',{name:'Home',exact:true}),21])
    await picker.waitFor()
    assert.equal(await signIn.locator('.brand-intro').count(),0)
    async function checkLogos(scheme){
     await Promise.all([signIn,consolePage].map(tab=>tab.locator(`html[data-theme="${scheme}"]`).waitFor()))
     for(const [logo,markWidth] of logos){
      const rendered=await logo.evaluate(element=>{
       const badge=element.querySelector('.brand-full-logo')
       const icon=element.querySelector('img, image')
       const wordmark=element.querySelector('.brand-wordmark')
       return {asset:icon.getAttribute('src')??icon.getAttribute('href'),
        slot:wordmark&&getComputedStyle(wordmark).fill,in:wordmark&&getComputedStyle(element.querySelector('.brand-in')).fill,
        background:getComputedStyle(badge??element).backgroundColor, width:(badge??icon).getBoundingClientRect().width}
      })
      assert.equal(rendered.asset,'/slotin-icon.svg')
      assert.equal(rendered.width,markWidth)
      if(markWidth!==21){
       assert.equal(rendered.slot,'rgb(255, 255, 255)')
       assert.equal(rendered.in,'rgb(25, 191, 139)')
       assert.ok(contrast(rendered.slot,rendered.background)>=4.5)
       assert.ok(contrast(rendered.in,rendered.background)>=4.5)
      }
     }
    }
    await picker.getByRole('button',{name:'Light Mode'}).click()
    await checkLogos('light')
    await Promise.all([signIn,consolePage].map(tab=>tab.emulateMedia({colorScheme:'light'})))
    await picker.getByRole('button',{name:'Dark Mode'}).click()
    await checkLogos('dark')
    await picker.getByRole('button',{name:'System Default'}).click()
    await checkLogos('light')
    await Promise.all([signIn,consolePage].map(tab=>tab.emulateMedia({colorScheme:'dark'})))
    await checkLogos('dark')
   } finally {await context.close()}
  }))
 })

 await t.test('opening logo animates once per document and clears before browsing',async()=>{
  const landing=await browser.newPage({viewport:{width:320,height:850},reducedMotion:'no-preference'})
  try {
   await landing.addInitScript(()=>{
    document.addEventListener('animationstart',event=>{
     if(event.animationName==='brand-intro-in')document.documentElement.dataset.introPlayed='true'
    })
   })
   await landing.goto(origin+'/')
   await landing.locator('html[data-intro-played="true"]').waitFor()
   await landing.locator('.brand-intro').waitFor({state:'detached'})
   await landing.evaluate(()=>delete document.documentElement.dataset.introPlayed)
   await landing.getByRole('navigation',{name:'Mobile navigation',exact:true}).getByRole('link',{name:'Explore'}).click()
   await landing.waitForURL('**/explore')
   assert.equal(await landing.locator('.brand-intro').count(),0)
   assert.equal(await landing.locator('html').getAttribute('data-intro-played'),null)
  } finally {await landing.close()}
 })

 await t.test('public, player and admin pages use both themes at desktop, tablet and mobile widths',async()=>{
  const day=dayKey(Date.now()+3*86400000)
  const {rows:[facility]}=await db.query("SELECT id FROM booking_facilities WHERE name='Browser Turf'")
  const bookingDetail='/booking/'+facility.id+'?date='+day
  const publicPages=['/','/explore','/matches/football-five','/venues','/venues/greenfield','/booking',bookingDetail,'/login','/register','/forgot-password',
   '/verify-email','/reset-password','/about','/contact','/privacy-policy','/terms','/support','/access-denied','/account-restricted','/unknown','/admin/login']
  const playerPages=['/home','/host-match','/my-matches','/matches/football-five/manage','/matches/football-five/chat','/newcomer-zone','/newcomer-pools/pool-1',
   '/notifications','/profile','/profile/edit','/saved','/settings','/booking/mine','/my-reports']
  const adminPages=['dashboard','users','matches','venues','categories','newcomer-pools','reports','analytics','announcements','support','settings'].map(name=>'/admin/'+name)
  await Promise.all([1440,800,320].map(async width=>{
   for(const theme of ['light','dark']){
    const context=await browser.newContext({viewport:{width,height:850},colorScheme:theme,reducedMotion:'reduce'})
    try {
     await context.addInitScript(value=>{try{localStorage.setItem('slotin.theme',value)}catch{}},theme)
     await context.route('**/api/auth/theme',route=>route.fulfill({json:{ok:true}}))
     const tab=await context.newPage()
     async function visit(route){
      await tab.goto(origin+route,{waitUntil:'domcontentloaded'})
      await tab.locator('main :is(h1,h2,h3),.auth-form h1').first().waitFor()
      const rendered=await tab.evaluate(()=>({
       theme:document.documentElement.dataset.theme,width:document.documentElement.scrollWidth,
       background:getComputedStyle(document.documentElement).backgroundColor,
       surfaces:[...document.querySelectorAll('.surface,.listing-card,.auth-shell,.admin-sidebar,.admin-table,.site-header,.bottom-nav')]
        .filter(element=>element.getClientRects().length).map(element=>getComputedStyle(element).backgroundColor)
      }))
      const label=`${route} at ${width}px in ${theme}`
      assert.equal(rendered.theme,theme,label)
      assert.equal(rendered.width,width,label)
      assert.equal(rendered.background,theme==='dark'?'rgb(5, 5, 5)':'rgb(246, 247, 246)',label)
      const surfaces=theme==='dark'?['rgb(22, 22, 22)','rgb(8, 8, 8)']:['rgb(255, 255, 255)']
      for(const surface of rendered.surfaces)assert.ok(surfaces.includes(surface),`${label} has surface ${surface}`)
      assert.ok(new URL(tab.url()).pathname===new URL(route,origin).pathname||route==='/support',label+' redirected unexpectedly')
     }
     for(const route of publicPages)await visit(route)
     if(width!==800){
      await visit('/')
      const hero=tab.locator('.hero')
      const accent=await hero.locator('h1 span').evaluate(element=>getComputedStyle(element).color)
      assert.equal(accent,theme==='dark'?'rgb(255, 255, 255)':'rgb(52, 211, 153)')
      assert.equal(await hero.locator('h1').evaluate(element=>getComputedStyle(element).color),theme==='dark'?'rgb(173, 173, 173)':'rgb(255, 255, 255)')
      const primary=hero.getByRole('link',{name:'Find a Match'})
      await tab.keyboard.press('Tab')
      assert.equal(await tab.locator('.skip').evaluate(element=>element.matches(':focus-visible')),true)
      await primary.focus()
      assert.equal(await primary.evaluate(element=>getComputedStyle(element).outlineStyle),'solid')
      await checkTextContrast(primary)
      const primaryDefault=await primary.evaluate(element=>getComputedStyle(element).backgroundColor)
      await primary.hover()
      await tab.waitForFunction(color=>getComputedStyle(document.querySelector('.hero .btn-primary')).backgroundColor!==color,primaryDefault)
      await checkTextContrast(primary)
      if(width===320){
       await tab.getByRole('button',{name:'Toggle navigation'}).click()
       const active=tab.getByRole('navigation',{name:'More navigation'}).getByRole('link',{name:'Home',exact:true})
       assert.equal(await active.getAttribute('aria-current'),'page')
       await checkTextContrast(active)
       assert.equal(await tab.evaluate(()=>document.documentElement.scrollWidth),320)
      }
      await visit(bookingDetail+'&start=0')
      await checkTextContrast(tab.getByRole('status').filter({hasText:'This selection is unavailable'}))
      await checkTextContrast(tab.locator('.booking-slots .booked').first())
      await checkTextContrast(tab.locator('.booking-slots .closed').first())
      const slot=tab.getByRole('button',{name:/available$/}).first()
      await slot.click()
      assert.equal(await slot.getAttribute('aria-pressed'),'true')
      await checkTextContrast(slot)
     }
     const signup=await context.request.post(origin+'/api/auth/register',{data:{name:'Theme Onboarding',email:`theme-${width}-${theme}@example.test`,city_id:'tvm',password:'ThemeTest!2026',terms:true}})
     assert.equal(signup.status(),201)
     const email=`theme-${width}-${theme}@example.test`
     const token=mailbox.link(email,'/verify-email').searchParams.get('token')
     assert.ok((await context.request.post(origin+'/api/auth/redeem',{data:{token,purpose:'verify'}})).ok())
     assert.ok((await context.request.post(origin+'/api/auth/login',{data:{email,password:'ThemeTest!2026'}})).ok())
     await visit('/onboarding')
     assert.ok((await loginRequest(context.request)).ok())
     for(const route of playerPages)await visit(route)
     assert.ok((await loginRequest(context.request,true)).ok())
     for(const route of adminPages)await visit(route)
     await visit('/admin/dashboard?section=bookings')
    }finally{await context.close()}
   }
  }))
 })
 await desktop.close()
 await mobile.close()
})

