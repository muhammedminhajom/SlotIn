import { readdir, readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { loadEnvironment, protectBrowserMapsKey } from './config.mjs'

export async function buildWebsite(directory='dist') {
  process.env.NODE_ENV='production'
  protectBrowserMapsKey(process.env)
  const { build }=await import('vite')
  await build({envPrefix:['VITE_GOOGLE_MAPS_API_KEY','VITE_GOOGLE_MAPS_MAP_ID'],build:{outDir:directory,emptyOutDir:true}})

  const privateNames=['DATABASE_URL','SUPABASE_SECRET_KEY','SMTP_USER','SMTP_PASS','GOOGLE_MAPS_API_KEY','GOOGLE_CLIENT_SECRET','ADMIN_PASSWORD']
  const files=await readdir(directory,{recursive:true})
  for (const file of files.filter(name=>/\.(js|css|html|map|json)$/i.test(name))) {
    const contents=await readFile(directory+'/'+file,'utf8')
    for (const name of privateNames) {
      const value=process.env[name]
      if (value&&contents.includes(value)) throw new Error('A private environment value was found in the public build: '+name+'.')
    }
    if (/\/auth\/demo|Sign in as demo|Illustrative listings|Open local demo/i.test(contents)) {
      throw new Error('A retired authentication shortcut or label was found in the public build.')
    }
  }
  console.log('SlotIn public build checks passed.')
}

if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    loadEnvironment()
    await buildWebsite()
  } catch (error) {
    console.error(error.message)
    process.exitCode=1
  }
}
