import { useMemo, useState } from 'react'
import { GoogleMap, PlaceSearch } from './maps'
import { coordinates, type Place, type Point } from './maps-sdk'
import type { City, Venue } from './model'

export function VenueLocationFields({venue,cities}:{venue?:Venue;cities:City[]}){
 const [name,setName]=useState(venue?.name??'')
 const [city,setCity]=useState(venue?.city_id??'')
 const [locality,setLocality]=useState(venue?.locality??'')
 const [address,setAddress]=useState(venue?.address??'')
 const [lat,setLat]=useState(String(venue?.latitude??''))
 const [lng,setLng]=useState(String(venue?.longitude??''))
 const [placeId,setPlaceId]=useState(venue?.google_place_id??'')
 const [source,setSource]=useState(venue?.google_coordinates_expires_at&&venue.latitude!=null?'cached':'manual')
 const [review,setReview]=useState(false)
 const [search,setSearch]=useState(false)
 const [preview,setPreview]=useState(false)
 const pins=useMemo(()=>{
  const point=coordinates({latitude:lat,longitude:lng})
  return point?[{id:'venue',title:'Venue position',point}]:[]
 },[lat,lng])
 function position(point:Point){setLat(point.lat.toFixed(6));setLng(point.lng.toFixed(6))}
 function apply(place:Place){
  if(place.displayName)setName(place.displayName.slice(0,100))
  if(place.formattedAddress)setAddress(place.formattedAddress.slice(0,300))
  const names=(place.addressComponents??[]).flatMap(part=>[part.longText,part.shortText??'']).map(text=>text.trim().toLowerCase())
  const matched=cities.find(item=>names.includes(item.name.toLowerCase()) ||
   (item.id==='tvm'&&names.includes('trivandrum')) || (item.id==='kochi'&&names.includes('cochin')) || (item.id==='kozhikode'&&names.includes('calicut')))
  if(matched)setCity(matched.id)
  const neighbourhood=(place.addressComponents??[]).find(part=>part.types.some(type=>type.startsWith('sublocality')||type==='neighborhood'))?.longText
  setLocality((matched?.localities.find(item=>names.includes(item.toLowerCase()))??neighbourhood??'').slice(0,100))
  setPlaceId(place.id)
  if(place.location){position(place.location.toJSON());setSource('selected');setPreview(true)}
  else{setLat('');setLng('');setSource('manual')}
  setReview(true)
 }
 return <div className="stack">
  <button type="button" className="btn btn-outline" onClick={()=>setSearch(value=>!value)}>{search?'Hide Google Places search':'Search Google Places'}</button>
  {search&&<><PlaceSearch onSelect={apply}/><p>Use the venue’s own records to verify suggested details, or enter them manually.</p></>}
  <label>Venue name<input name="name" required minLength={2} maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label>
  <label>City<select required name="city_id" value={city} onChange={e=>setCity(e.target.value)}><option value="">Select city</option>{cities.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
  <label>Locality<input name="locality" required minLength={2} maxLength={100} value={locality} onChange={e=>setLocality(e.target.value)}/></label>
  <label>Address<input name="address" required minLength={4} maxLength={300} value={address} onChange={e=>setAddress(e.target.value)}/></label>
  {review&&<label className="check"><input type="checkbox" required/>I verified the listing details against the venue’s own information.</label>}
  <label>Google Place ID<input name="google_place_id" maxLength={512} value={placeId} onChange={e=>setPlaceId(e.target.value)}/></label>
  <div className="form-grid"><label>Latitude (optional)<input name="latitude" type="number" step="any" min={-90} max={90} value={lat} onChange={e=>{setLat(e.target.value)}}/></label>
  <label>Longitude (optional)<input name="longitude" type="number" step="any" min={-180} max={180} value={lng} onChange={e=>{setLng(e.target.value)}}/></label></div>
  {source!=='manual'&&<div className="button-row"><p>Google-sourced coordinates are temporary.</p><button type="button" className="btn btn-outline btn-small" onClick={()=>{setSource('manual');setLat('');setLng('')}}>Enter independent coordinates</button></div>}
  <input type="hidden" name="google_location_source" value={pins.length?source:'manual'}/>
  <button type="button" className="btn btn-outline" onClick={()=>setPreview(value=>!value)}>{preview?'Hide map preview':'Show map preview'}</button>
  {preview&&<><p>Click the map or enter coordinates to place a marker. Drag it to adjust the venue position.</p><GoogleMap key={placeId} pins={pins} move={position} label="Editable venue location"/></>}
 </div>
}
