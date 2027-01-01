import express from 'express'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { first } from './db.mjs'
import { getSession } from './auth.mjs'
import { matchSelect, publicMatch } from './player.mjs'
import publicMeta from './public-page-meta.json' with {type:'json'}

const pages={
  '/':{title:'SlotIn | Find Your Game. Meet Your Team.',description:'Discover local sports matches, venues and welcoming sports communities across Kerala.'},
  '/explore':{title:'Explore Matches',description:'Find local sports matches by city, sport, date and skill level.'},
  '/venues':{title:'Explore Venues',description:'Find sports venues, turfs and courts across Kerala.'},
  '/booking':{title:'Book a Sports Facility',description:'Check availability and reserve sports turfs and courts on SlotIn.'},
  ...Object.fromEntries(Object.entries(publicMeta).map(([path,meta])=>['/'+path,meta]))
}
const privatePage=/^\/(?:admin(?:\/(?:login|dashboard|users|matches|venues|categories|newcomer-pools|reports|analytics|announcements|support|settings))?|settings(?:\/(?:general|account|confirm-email|security|privacy|notifications|sports|location|accessibility|blocked-users|help|about|account-management))?|login|register|verify-email|forgot-password|reset-password|account-restricted|access-denied|onboarding|home|host-match|my-matches|notifications|profile(?:\/edit)?|saved|support|my-reports|newcomer-zone|newcomer-pools\/[a-z0-9-]{1,80}|matches\/[a-z0-9-]{1,80}\/(?:manage|chat))\/?$/i
const escape=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))

export function mountWebsite(app,db,origin,{production=true,directory='dist'}={}) {
  // Browsers normalize HTML line endings before checking inline script hashes.
  const index=readFileSync(directory+'/index.html','utf8').replace(/\r\n?/g,'\n')
  const hashes=Array.from(index.matchAll(/<script>([\s\S]*?)<\/script>/g),([,body])=>"'sha256-"+createHash('sha256').update(body).digest('base64')+"'")
  if (production) app.use((_req,res,next)=>{
    res.set('Content-Security-Policy',[
      "default-src 'self'","base-uri 'none'","object-src 'none'","frame-ancestors 'none'","form-action 'self'",
      `script-src 'self' ${hashes.join(' ')} https://*.googleapis.com https://*.gstatic.com https://*.google.com`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com","font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:","connect-src 'self' https://*.googleapis.com https://*.gstatic.com https://*.google.com",
      "frame-src https://*.google.com","worker-src 'self' blob:"
    ].join('; '))
    res.set('Strict-Transport-Security','max-age=31536000')
    next()
  })
  function html(path,meta) {
    const title=meta?.title?(path==='/'?meta.title:meta.title+' | SlotIn'):'SlotIn | Find Your Game. Meet Your Team.'
    const url=meta?origin+path:null
    return index.replace(/<title>[^<]*<\/title>/,()=>`<title>${escape(title)}</title>`)
      .replace(/(property="og:title" content=")[^"]*/,(_match,start)=>start+escape(title))
      .replace(/((?:name="description"|property="og:description") content=")[^"]*/g,(_match,start)=>start+escape(meta?.description??pages['/'].description))
      .replaceAll('content="/media/slotin-logo-1024.png"',`content="${escape(origin)}/media/slotin-logo-1024.png"`)
      .replace('</head>',()=>url?`<link rel="canonical" href="${escape(url)}"><meta property="og:url" content="${escape(url)}"></head>`:
        '<meta name="robots" content="noindex,nofollow"></head>')
  }
  function privateHtml(res,status=200) {
    res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}).status(status).type('html').send(html())
  }
  app.get('/robots.txt',(_req,res)=>res.type('text/plain').send('User-agent: *\nDisallow: /api/\nSitemap: '+origin+'/sitemap.xml\n'))
  app.get('/sitemap.xml',(_req,res)=>{
    res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+
      Object.keys(pages).map(path=>'<url><loc>'+escape(origin+path)+'</loc></url>').join('')+'</urlset>')
  })
  app.get('/privacy',(_req,res)=>res.redirect(308,'/privacy-policy'))
  app.get('/index.html',(_req,res)=>res.redirect(308,'/'))
  app.use('/assets',express.static(directory+'/assets',{index:false,maxAge:'1y',immutable:true,fallthrough:true}))
  app.use(express.static(directory,{index:false,redirect:false,maxAge:'1h'}))
  app.get('/matches/:id',async (req,res,next)=>{
    const id=req.params.id
    if (!/^[a-z0-9-]{1,80}$/.test(id)) return next()
    const match=await first(db,matchSelect+` WHERE m.id=$1 AND ${publicMatch}`,[id])
    if (match) return res.type('html').send(html('/matches/'+id,{title:match.title,
      description:`${match.sport_name} at ${match.venue_name} in ${match.city_name}. View match details on SlotIn.`}))
    const viewer=await getSession(db,req)
    const allowed=viewer&&await first(db,`SELECT 1 FROM matches m WHERE id=$1 AND (host_id=$2 OR EXISTS
      (SELECT 1 FROM match_participants WHERE match_id=m.id AND user_id=$2 AND status='confirmed'))`,[id,viewer.id])
    privateHtml(res,allowed?200:404)
  })
  app.get('/venues/:id',async (req,res,next)=>{
    const id=req.params.id
    if (!/^[a-z0-9-]{1,80}$/.test(id)) return next()
    const venue=await first(db,'SELECT v.name,c.name AS city FROM venues v JOIN cities c ON c.id=v.city_id WHERE v.id=$1 AND v.active AND c.active',[id])
    if (!venue) return privateHtml(res,404)
    res.type('html').send(html('/venues/'+id,{title:venue.name,description:`Find venue details and sports matches at ${venue.name} in ${venue.city}.`}))
  })
  app.get('/{*path}',(req,res)=>{
    const path=req.path.toLowerCase().replace(/\/$/,'')||'/'
    if (Object.hasOwn(pages,path)) return res.type('html').send(html(path,pages[path]))
    if (privatePage.test(path)||/^\/(?:admin\/bookings|booking\/(?:mine|[a-f0-9-]{36}))$/.test(path)) return privateHtml(res)
    if (/^\/(assets|media)\//i.test(path)) return res.status(404).type('text/plain').send('Asset not found.')
    privateHtml(res,404)
  })
  app.use((error,_req,res,_next)=>{
    if (res.headersSent) return res.end()
    console.error('SlotIn page failed.',{code:error.code})
    res.set({'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'})
    res.status(500).type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><link rel="icon" href="/favicon.svg"><title>SlotIn | Service unavailable</title><main style="max-width:36rem;margin:12vh auto;padding:1.5rem;font:1rem system-ui"><img src="/slotin-icon.svg" width="56" height="56" alt="SlotIn"><h1>We couldn't load that page</h1><p>Try again in a moment.</p><a href="/">Back to SlotIn</a></main></html>`)
  })
}
