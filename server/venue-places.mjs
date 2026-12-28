import { fail } from './http.mjs'

export function venuePlaces(apiKey, request=fetch) {
  if (!apiKey?.trim()) return null
  async function places(path, fields, body) {
    let response
    try {
      response=await request('https://places.googleapis.com/v1/places'+path,{
        method:body?'POST':'GET',
        headers:{'X-Goog-Api-Key':apiKey,'X-Goog-FieldMask':fields,...(body&&{'Content-Type':'application/json'})},
        body:body&&JSON.stringify(body),signal:AbortSignal.timeout(6000)
      })
      if (response.ok) return await response.json()
    } catch {}
    if (response?.status===404&&!body) fail(400,'Google Maps could not find that place. Check the selection or submit manually.')
    fail(502,'Google Maps search is unavailable. You can enter the venue manually.')
  }
  return {
    async search(query,{city,locality,sport}) {
      const result=await places(':searchText','places.id,places.displayName,places.formattedAddress,places.location,places.attributions',{
        textQuery:[query,sport,'sports venue',locality,city,'India'].filter(Boolean).join(', '),
        pageSize:5,regionCode:'IN',languageCode:'en'
      })
      return (result.places??[]).filter(place=>place.id&&place.displayName?.text).map(place=>({
        id:place.id,name:place.displayName.text,address:place.formattedAddress??'',
        latitude:place.location?.latitude,longitude:place.location?.longitude,
        attributions:(place.attributions??[]).map(({provider})=>provider).filter(Boolean)
      }))
    },
    async verify(id) {
      const place=await places('/'+encodeURIComponent(id),'id')
      if (place.id!==id) fail(400,'Select the current Google Maps listing for this venue.')
    }
  }
}
