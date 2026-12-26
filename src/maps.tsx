import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import { coordinates, distanceKm, fallbackCenter, loadMaps, mapId, mapsAuthError, mapsUrl, type MapLibrary, type MapObject, type MarkerLibrary, type Point, type Place, type PlacesLibrary, browserKey } from './maps-sdk'
import { isUpcoming, money, type Match, type Venue } from './model'
import { useStore } from './state'
import { useTheme } from './theme'

export function useLocationPoint(){
 const [point,setPoint]=useState<Point|null>(null)
 const [notice,setNotice]=useState('')
 const [locating,setLocating]=useState(false)
 function locate(){
  if(!navigator.geolocation){setNotice('Location is unavailable. Search by city or locality.');return}
  setLocating(true);setNotice('')
  navigator.geolocation.getCurrentPosition(({coords})=>{
   setPoint({lat:coords.latitude,lng:coords.longitude});setLocating(false)
  },error=>{
   setNotice(error.code===1?'Location permission was denied. Search by city or locality.':'Could not find your location. Search by city or locality.');setLocating(false)
  },{timeout:9000,maximumAge:30000})
 }
 return {point,notice,locating,locate}
}

type Pin={id:string;title:string;point:Point}
type MapProps={pins:Pin[];center?:Point|null;select?:(ids:string[])=>void;move?:(point:Point)=>void;label?:string}
type Viewport={center:Point;zoom?:number}
export function GoogleMap(props:MapProps){
 const {scheme}=useTheme()
 const {user}=useStore()
 const mapScheme=user?.settings?.location?.mapTheme==='light'&&!location.pathname.startsWith('/admin')?'light':scheme
 const viewport=useRef<Viewport|null>(null)
 return <MapCanvas key={mapScheme} {...props} scheme={mapScheme} viewport={viewport}/>
}
function MapCanvas({pins,center,select,move,label='Google map',scheme,viewport}:MapProps&{scheme:'light'|'dark';viewport:RefObject<Viewport|null>}){
 const element=useRef<HTMLDivElement>(null)
 const callbacks=useRef({select,move})
 callbacks.current={select,move}
 const mapsAvailable=Boolean(browserKey&&mapId)
 const [status,setStatus]=useState(mapsAvailable?'Loading Google Maps…':'Interactive maps are unavailable. You can still use the venue address and directions.')
 const [runtime,setRuntime]=useState<{map:MapObject;Bounds:Awaited<ReturnType<typeof loadMaps>>['LatLngBounds'];Marker:MarkerLibrary['AdvancedMarkerElement']}|null>(null)
 const [reset,setReset]=useState(0)
 const dragging=Boolean(move)
 const pinned=useRef(false)
 const lastReset=useRef(0)
 const restored=useRef(false)
 useEffect(()=>{
  if(!mapsAvailable)return
  let active=true
  let instance:MapObject|undefined
  const container=element.current!
  let timeout:number|undefined
  let tiles:{remove():void}|undefined
  function authFailure(){if(active)setStatus(mapsAuthError)}
  window.addEventListener('slotin:maps-auth-error',authFailure)
  void loadMaps().then(async sdk=>{
   const [maps,marker]=await Promise.all([sdk.importLibrary('maps') as Promise<MapLibrary>,sdk.importLibrary('marker') as Promise<MarkerLibrary>])
   if(!active)return
   const previous=viewport.current
   restored.current=Boolean(previous)
   const map=new maps.Map(container,{center:previous?.center??fallbackCenter,zoom:previous?.zoom??11,mapId,
    colorScheme:scheme==='dark'?'DARK':'LIGHT',backgroundColor:scheme==='dark'?'#17152f':'#f5f4fb',
    zoomControl:true,streetViewControl:false,mapTypeControl:false,gestureHandling:'cooperative'})
   instance=map
   timeout=window.setTimeout(()=>setStatus('Google Maps is unavailable or its quota was reached. Use the listing directions below.'),16000)
   tiles=map.addListener('tilesloaded',()=>{window.clearTimeout(timeout);setStatus(previous=>previous===mapsAuthError?previous:'')})
   setRuntime({map,Bounds:sdk.LatLngBounds,Marker:marker.AdvancedMarkerElement})
  }).catch(error=>{if(active)setStatus(error.message)})
  return ()=>{
   active=false
   const lastCenter=instance?.getCenter?.()?.toJSON()
   if(lastCenter)viewport.current={center:lastCenter,zoom:instance?.getZoom()}
   window.removeEventListener('slotin:maps-auth-error',authFailure);window.clearTimeout(timeout);tiles?.remove();container.replaceChildren()
  }
 },[scheme,viewport])
 const map=runtime?.map
 useEffect(()=>{
  if(!map||!runtime)return
  if(restored.current){restored.current=false;pinned.current=Boolean(pins.length);return}
  if(dragging&&pinned.current&&reset===lastReset.current)return
  lastReset.current=reset
  if(center||pins.length<=1){map.setCenter(center??pins[0]?.point??fallbackCenter);map.setZoom(center||pins.length?13:11);if(pins.length)pinned.current=true;return}
  const bounds=new runtime.Bounds()
  for(const pin of pins)bounds.extend(pin.point)
  map.fitBounds(bounds,48)
 },[map,runtime,pins,center,dragging,reset])
 useEffect(()=>{
  if(!runtime)return
  const {map,Marker}=runtime
  let markers:{marker:InstanceType<typeof Marker>;listener?:{remove():void}}[]=[]
  function clear(){for(const entry of markers){entry.listener?.remove();entry.marker.map=null}markers=[]}
  function draw(){
   clear()
   const zoom=map.getZoom()??11
   const cell=360*58/(256*2**zoom)
   const clusters=new Map<string,Pin[]>()
   for(const pin of pins){
    const key=dragging?pin.id:`${Math.floor(pin.point.lat/cell)}:${Math.floor(pin.point.lng/cell)}`
    const group=clusters.get(key)??[];group.push(pin);clusters.set(key,group)
   }
   for(const group of clusters.values()){
    const [{title,point}]=group
    const isCluster=group.length>1
    const content=document.createElement(isCluster?'span':'img')
    if(content instanceof HTMLImageElement){content.src='/slotin-icon.svg';content.width=32;content.height=32;content.alt=''}
    else{content.className='map-cluster';content.textContent=String(group.length)}
    const marker=new Marker({map,position:point,content,title:isCluster?`${group.length} venues`:title,gmpClickable:!dragging,gmpDraggable:dragging})
    const listener=dragging?marker.addListener('dragend',()=>{
     const pos=marker.position
     if(pos)callbacks.current.move?.('toJSON' in pos?pos.toJSON():pos)
    }):marker.addListener('click',()=>{
     callbacks.current.select?.(group.map(pin=>pin.id))
     if(isCluster&&zoom<18){map.setCenter(point);map.setZoom(zoom+2)}
    })
    markers.push({marker,listener})
   }
  }
  draw()
  const change=dragging?undefined:map.addListener('zoom_changed',draw)
  const place=dragging?map.addListener('click',event=>{
   if(event?.latLng)callbacks.current.move?.(event.latLng.toJSON())
  }):undefined
  return ()=>{place?.remove();change?.remove();clear()}
 },[runtime,pins,dragging])
 return <div className="stack"><div className="map-canvas" aria-label={label} ref={element} hidden={!mapsAvailable}/>{status&&<p role="status" className="map-status">{status}</p>}{runtime&&<button type="button" className="btn btn-outline btn-small" onClick={()=>setReset(n=>n+1)}>Reset map</button>}</div>
}

export function DirectionsLinks({venue,address,both=false}:{venue:Venue|Pick<Match,'latitude'|'longitude'|'google_place_id'>;address:string;both?:boolean}){
 return <div className="button-row"><a className="btn btn-outline btn-small" href={mapsUrl(venue,address,true)} target="_blank" rel="noopener noreferrer">Get Directions</a>
 {both&&<a className="btn btn-outline btn-small" href={mapsUrl(venue,address)} target="_blank" rel="noopener noreferrer">Open in Google Maps</a>}</div>
}

export function VenueMap({venues,point,selectVenue}:{venues:Venue[];point?:Point|null;selectVenue?:(id:string)=>void}){
 const {catalog}=useStore()
 const [selected,setSelected]=useState<string[]>([])
 const detail=useRef<HTMLDivElement>(null)
 const pins=useMemo(()=>venues.flatMap(venue=>{const pin=coordinates(venue);return pin?[{id:venue.id,title:venue.name,point:pin}]:[]}),[venues])
 const current=venues.filter(venue=>selected.includes(venue.id))
 function open(ids:string[]){
  setSelected(ids)
  if(window.matchMedia('(max-width: 620px)').matches)requestAnimationFrame(()=>detail.current?.scrollIntoView({block:'nearest'}))
 }
 return <section className="surface stack"><GoogleMap pins={pins} center={point} select={open} label="Venue locations"/>
  {pins.length<venues.length&&<p>{venues.length-pins.length} venues have address and directions only.</p>}
  {venues.length===0&&<p>No venues match the selected filters.</p>}
  {venues.length>0&&<label>Venue on map or list<select value={current.length===1?current[0].id:''} onChange={e=>setSelected(e.target.value?[e.target.value]:[])}><option value="">Select a venue</option>{venues.map(venue=><option key={venue.id} value={venue.id}>{venue.name} · {venue.city_name}</option>)}</select></label>}
  {current.length>0&&<div className="stack" aria-label="Selected venues" ref={detail}><button type="button" className="btn btn-outline btn-small" onClick={()=>setSelected([])}>Close venue details</button>{current.map(venue=><article className="venue-map-popup" key={venue.id} aria-live="polite">{venue.images[0]&&<img src={venue.images[0]} alt="" loading="lazy"/>}<div className="stack"><h3>{venue.name}</h3><p>{venue.address} · {venue.locality}, {venue.city_name}</p><p>{venue.sports.map(id=>catalog?.sports.find(s=>s.id===id)?.name??id).join(', ')} · {money(venue.rate)} per hour</p><div className="button-row">{selectVenue?<button type="button" className="btn btn-primary btn-small" onClick={()=>selectVenue(venue.id)}>Select venue</button>:<Link className="btn btn-primary btn-small" to={'/venues/'+venue.id}>View Venue</Link>}<DirectionsLinks venue={venue} address={`${venue.name}, ${venue.address}`}/></div></div></article>)}</div>}
 </section>
}

export function VenueLocation({title,address,venue}:{title:string;address:string;venue:Venue|Pick<Match,'latitude'|'longitude'|'google_place_id'>}){
 const [show,setShow]=useState(false)
 const pin=useMemo(()=>coordinates(venue),[venue])
 const pins=useMemo(()=>pin?[{id:'venue',title,point:pin}]:[],[pin,title])
 const {point,notice,locate,locating}=useLocationPoint()
 return <div className="stack"><DirectionsLinks venue={venue} address={`${title}, ${address}`} both/>
  {pin?<><div className="button-row"><button type="button" className="btn btn-outline btn-small" onClick={()=>setShow(v=>!v)}>{show?'Hide map':'Show venue map'}</button><button type="button" className="btn btn-outline btn-small" onClick={locate} disabled={locating}>{locating?'Locating…':'Use My Location'}</button></div>
  {point&&<p>About {distanceKm(point,pin).toFixed(1)} km away, straight-line distance.</p>}{notice&&<p role="status">{notice}</p>}{show&&<GoogleMap pins={pins} label={`Map for ${title}`}/>}</>:<p>Map pin unavailable. Use the venue address for directions.</p>}</div>
}

export function nearbyMatches(matches:Match[],point:Point){
 return matches.filter(match=>match.status==='approved'&&isUpcoming(match)&&coordinates(match)).sort((a,b)=>distanceKm(point,coordinates(a)!)-distanceKm(point,coordinates(b)!))
}

export function PlaceSearch({onSelect,label='Search Google Places'}:{onSelect:(place:Place)=>void;label?:string}){
 const [error,setError]=useState('')
 const host=useRef<HTMLDivElement>(null)
 const callback=useRef(onSelect)
 callback.current=onSelect
 useEffect(()=>{
  if(!browserKey)return
  const node=host.current!
  let active=true, request=0
  let widget:HTMLElement|undefined
  function failed(){if(active)setError('Google Places is unavailable. You can enter the venue manually.')}
  async function selectPlace(event:Event){
   const current=++request
   try{
    const place=(event as Event&{placePrediction:{toPlace():Place}}).placePrediction.toPlace()
    await place.fetchFields({fields:['id','displayName','formattedAddress','location','addressComponents']})
    if(active&&request===current){setError('');callback.current(place)}
   }catch{if(request===current)failed()}
  }
  void loadMaps().then(sdk=>sdk.importLibrary('places') as Promise<PlacesLibrary>).then(({PlaceAutocompleteElement})=>{
   if(!active)return
   widget=new PlaceAutocompleteElement({includedRegionCodes:['in']})
   widget.setAttribute('aria-label',label);widget.addEventListener('gmp-select',selectPlace);widget.addEventListener('gmp-error',failed)
   node.append(widget)
  }).catch(failed)
  window.addEventListener('slotin:maps-auth-error',failed)
  return ()=>{active=false;window.removeEventListener('slotin:maps-auth-error',failed);widget?.removeEventListener('gmp-select',selectPlace);widget?.removeEventListener('gmp-error',failed);widget?.remove()}
 },[label])
 return browserKey?<div className="stack"><p>{label}</p><div ref={host}/>{error&&<p role="status">{error}</p>}</div>:<p>Place search is unavailable. Enter the venue details manually.</p>
}
