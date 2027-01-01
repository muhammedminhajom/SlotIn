import { Router } from 'express'
import sharp from 'sharp'
import { first } from './db.mjs'
import { fail, uuid } from './http.mjs'
import { getSession } from './auth.mjs'
import { z } from 'zod'

export async function checkedImage(value) {
  const [header,encoded]=value.split(',')
  const raw=Buffer.from(encoded,'base64')
  const expected=header.slice('data:image/'.length,header.indexOf(';'))
  if (raw.length>800000) fail(400,'Choose an image under 800 KB.')
  try {
    const source=sharp(raw,{limitInputPixels:12000000,failOn:'warning'})
    const info=await source.metadata()
    if (info.format!==expected||!info.width||!info.height||info.pages>1) throw new Error('Invalid still image.')
    const data=await source.rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).webp({quality:80}).toBuffer()
    if (data.length<16||data.length>800000) throw new Error('Image exceeds the processed size limit.')
    return {mime:'image/webp',data}
  } catch {
    fail(400,'Choose a valid, static PNG, JPEG or WebP image under 800 KB.')
  }
}

export async function cleanPicture(input) {
  const {mime,data}=await checkedImage(input)
  return 'data:'+mime+';base64,'+data.toString('base64')
}

export async function storeListingImage(db,input) {
  if (!input.startsWith('data:')) {
    if (input.startsWith('/api/media/')) {
      const id=uuid.parse(input.split('/').at(-1))
      if (!await first(db,'SELECT id FROM media_uploads WHERE id=$1',[id])) fail(400,'This image is unavailable.')
    }
    return input
  }
  const {mime,data}=await checkedImage(input)
  const image=await first(db,'INSERT INTO media_uploads(mime,data) VALUES($1,$2) RETURNING id',[mime,data])
  return '/api/media/'+image.id
}

export function mediaRoutes(db) {
  const router=Router()
  router.get('/:id',async (req,res)=>{
    const id=uuid.parse(req.params.id)
    const url='/api/media/'+id
    const admin=await getSession(db,req,true)
    const image=await first(db,`SELECT i.mime,i.data FROM media_uploads i WHERE i.id=$1 AND ($3::boolean OR
      EXISTS (SELECT 1 FROM venue_images vi JOIN venues v ON v.id=vi.venue_id JOIN cities c ON c.id=v.city_id
        WHERE vi.url=$2 AND v.active AND c.active)
      OR EXISTS (SELECT 1 FROM booking_facilities f JOIN venues v ON v.id=f.venue_id JOIN cities c ON c.id=v.city_id
        WHERE f.photo=$2 AND f.active AND v.booking_enabled AND v.active AND c.active
          AND EXISTS (SELECT 1 FROM booking_schedules WHERE facility_id=f.id))
      OR EXISTS (SELECT 1 FROM sports_categories s WHERE s.image=$2 AND (s.active OR EXISTS(
        SELECT 1 FROM matches m WHERE m.sport_id=s.id AND m.published_at IS NOT NULL)))
    )`,[id,url,admin?.role==='super_admin'])
    if (!image) fail(404,'This image is unavailable.')
    res.set('Cache-Control',admin?'private, no-store':'public, max-age=300').type(image.mime).send(Buffer.from(image.data))
  })
  return router
}
