export const cities = [
  ['tvm','Thiruvananthapuram',['Karyavattom','Palayam','Kowdiar','Kazhakkoottam','Vellayambalam']],
  ['kochi','Kochi',['Panampilly Nagar','Edappally','Kakkanad','Fort Kochi']],
  ['kozhikode','Kozhikode',['Beach Road','Nadakkavu','Kottooli']],
  ['thrissur','Thrissur',['Ayyanthole','Punkunnam','Swaraj Round']],
  ['kollam','Kollam',['Asramam','Kadappakada','Chinnakada']]
]
export const sports = [
  ['football','Football','goal','football',10], ['badminton','Badminton','racket','badminton',6],
  ['cricket','Cricket','bat','cricket',12], ['basketball','Basketball','ball','basketball',10],
  ['volleyball','Volleyball','volley','basketball',12], ['tennis','Tennis','tennis','badminton',4],
  ['table-tennis','Table Tennis','paddle','badminton',4], ['running','Running','run','community',15],
  ['box-cricket','Box Cricket','bat','cricket',12]
]

const media=(name)=>'/media/'+name+'.webp'

export async function seedReference(db) {
  await db.transaction(async (tx) => {
    for (const [id,name,localities] of cities) await tx.query('INSERT INTO cities(id,name,localities) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[id,name,localities])
    for (const [id,name,icon,image,slots] of sports) await tx.query('INSERT INTO sports_categories(id,name,icon,image,default_slots) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING',[id,name,icon,media(image),slots])
    await tx.query(`INSERT INTO platform_settings(key,value) VALUES('support_email','"supportstolin@gmail.com"') ON CONFLICT DO NOTHING`)
  })
}
