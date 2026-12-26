import { first } from '../server/db.mjs'
import { hashPassword } from '../server/auth.mjs'
import { cities, sports, seedReference } from '../server/seed.mjs'

export const fixturePlayer='arjun.nair@example.test'
export const fixtureAdmin='fixture-admin@example.test'
export const fixturePassword='IsolatedFixture!2026'

const venues = [
  ['greenfield','Greenfield Turf Arena',0,'Karyavattom',1200,'football',['football','volleyball']],
  ['jimmy-george','Jimmy George Courts',0,'Palayam',700,'badminton',['badminton','table-tennis']],
  ['panampilly','Panampilly Hoops',1,'Panampilly Nagar',900,'basketball',['basketball','volleyball']],
  ['malabar','Malabar Cricket Nets',2,'Beach Road',1000,'cricket',['cricket','box-cricket']],
  ['kowdiar','Kowdiar Park Track',0,'Kowdiar',0,'community',['running']],
  ['technopark','Technopark Sports Club',0,'Kazhakkoottam',650,'badminton',['badminton','tennis']],
  ['edappally','Edappally Box Arena',1,'Edappally',1400,'cricket',['box-cricket','football']],
  ['kakkanad','Kakkanad Racquet Club',1,'Kakkanad',800,'badminton',['tennis','badminton']],
  ['fort-kochi','Fort Kochi Recreation Park',1,'Fort Kochi',0,'community',['running']],
  ['nadakkavu','Nadakkavu Indoor Sports',2,'Nadakkavu',600,'badminton',['badminton','table-tennis']],
  ['kottooli','Kottooli Five-a-Side',2,'Kottooli',1100,'football',['football']],
  ['ayyanthole','Ayyanthole Sports Centre',3,'Ayyanthole',850,'basketball',['basketball','volleyball']],
  ['punkunnam','Punkunnam Turf',3,'Punkunnam',1000,'football',['football','box-cricket']],
  ['asramam','Asramam Play Courts',4,'Asramam',700,'badminton',['tennis','badminton','running']],
  ['kadappakada','Kadappakada Sports Arena',4,'Kadappakada',950,'cricket',['cricket','volleyball']]
]
const names = ['Arjun Nair','Diya Thomas','Meera Menon','Nikhil Varma','Aditi Krishnan','Adil Rahman','Neha Joseph','Rohan Pillai','Fathima Ali','Vivek Babu','Anjali Nambiar','Ishan Mathew','Sana Suresh','Kiran Raj','Asha Balakrishnan','Vishnu Kumar','Noor Ibrahim','Dev Nandan','Aparna Das','Joel George']
const media = (name) => '/media/' + name + '.webp'
const date = (days, time) => {
  const day = new Intl.DateTimeFormat('en-CA',{ timeZone:'Asia/Kolkata', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date(Date.now()+days*86400000))
  return new Date(day + 'T' + time + ':00+05:30')
}

export async function seedFixtures(db) {
  await seedReference(db)
  const credential=await hashPassword(fixturePassword)
  const admin=await first(db,`INSERT INTO profiles(email,password_hash,name,verified,onboarded)
    VALUES($1,$2,'SlotIn Admin',true,true) RETURNING id`,[fixtureAdmin,credential])
  await db.query("INSERT INTO user_roles(user_id,role) VALUES($1,'super_admin')",[admin.id])
  await db.transaction(async (tx) => {
    const users = []
    for (const [index,name] of names.entries()) {
      const user = await first(tx,`INSERT INTO profiles(email,name,full_name,city_id,verified,onboarded,newcomer,public_profile,password_hash)
        VALUES($1,$2,$2,$3,true,true,$4,true,$5) RETURNING id`,[name.toLowerCase().replaceAll(' ','.')+'@example.test',name,cities[index%5][0],index%3===0,credential])
      users.push(user.id)
      await tx.query('INSERT INTO user_roles(user_id) VALUES($1)',[user.id])
    }
    for (const [id,name,city,locality,rate,image,venueSports] of venues) {
      await tx.query('INSERT INTO venues(id,name,city_id,locality,address,rate,amenities) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [id,name,cities[city][0],locality,locality+', '+cities[city][1]+', Kerala',rate,'Drinking water, Restrooms, Parking nearby'])
      await tx.query('INSERT INTO venue_images(venue_id,url) VALUES($1,$2)',[id,media(image)])
      for (const sport of venueSports) await tx.query('INSERT INTO venue_sports VALUES($1,$2)',[id,sport])
    }
    const features = [
      ['football-five','Football 5-a-side','football','greenfield','Intermediate',10,6,120,'18:30'],
      ['badminton-doubles','Evening Badminton Doubles','badminton','jimmy-george','Beginner',6,4,90,'19:00'],
      ['basketball-pickup','Sunday Pick-up Basketball','basketball','panampilly','Casual',10,7,100,'08:00'],
      ['cricket-nets','Weekend Cricket Nets','cricket','malabar','Intermediate',12,8,100,'08:30'],
      ['morning-5k','Kowdiar Community 5K','running','kowdiar','Beginner',15,8,0,'06:30']
    ]
    for (let index=0; index<31; index++) {
      const venue = venues[index%venues.length]
      const sport = index%2 ? venue[6].at(-1) : venue[6][0]
      const [id,title,sportId,venueId,skill,cap,existing,price,time] = features[index] ??
        ['game-'+(index+1),sports.find(item=>item[0]===sport)[1]+' at '+venue[3],sport,venue[0],['Beginner','Intermediate','Casual'][index%3],10,4+index%6,venue[4]/10,index%2?'07:30':'18:00']
      const starts = date(index<5?index+1:5+Math.floor(index/3),time)
      const ends = new Date(+starts+60*60*1000)
      const status = index===30?'pending':'approved'
      await tx.query(`INSERT INTO matches(id,title,sport_id,venue_id,host_id,description,starts_at,ends_at,skill,capacity,existing,price,beginner,newcomer,equipment,rules,cancellation,status,published_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13,$14,$15,$16,$17,CASE WHEN $17='approved' THEN now() END)`,
        [id,title,sportId,venueId,users[index%20],'A friendly game with local players. Arrive ten minutes early to warm up and meet the group.',starts,ends,skill,cap,existing,price,skill!=='Intermediate','Water bottle and appropriate sports shoes.','Respect all players and follow the venue rules.','Leave in My Matches as soon as your plans change.',status])
    }
    const poolNames = ['Technopark Newcomers Doubles','Kazhakootam Weekend 5s','Panampilly Beginner Hoops','Malabar Cricket Starters','Kowdiar Morning 5K']
    const poolVenues = [venues[5],venues[0],venues[2],venues[3],venues[4]]
    for (const [index,name] of poolNames.entries()) {
      const venue = poolVenues[index]
      const id = 'pool-'+(index+1)
      await tx.query("INSERT INTO newcomer_pools(id,name,sport_id,venue_id,starts_at,skill,capacity) VALUES($1,$2,$3,$4,$5,'Beginner',$6)",[id,name,venue[6][0],venue[0],date(index+3,'07:30'),index===0?6:10])
      for (const user of users.slice(index,index+4)) await tx.query('INSERT INTO pool_members(pool_id,user_id) VALUES($1,$2)',[id,user])
      await tx.query('INSERT INTO announcements(title,body,city_id,published) VALUES($1,$2,$3,true)',
        ['What’s on in '+cities[index][1],'Explore this week’s community games and newcomer pools. Check match details for the schedule.',cities[index][0]])
    }
    await tx.query("INSERT INTO notifications(user_id,title,body,href) VALUES($1,'Welcome to SlotIn','Pick a game and meet your team.','/explore')",[users[0]])
    await tx.query("INSERT INTO reports(reporter_id,category,description,target) VALUES($1,'Incorrect venue details','Please check the directions listed for this venue.','/venues/greenfield')",[users[1]])
  })
}

export function testMailbox() {
  const messages=[]
  const mailer={sendMail:async message=>{messages.push(message)}}
  const link=(address,path)=>{
    const message=messages.findLast(item=>item.to===address&&item.text.includes(path))
    if (!message) throw new Error('The expected verification or recovery email was not captured.')
    return new URL(message.text.split(' ').at(-1))
  }
  return {mailer,link}
}
