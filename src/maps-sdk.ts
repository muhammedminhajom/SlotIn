export type Point={lat:number;lng:number}
export type Coordinates={latitude?:number|string|null;longitude?:number|string|null;google_place_id?:string|null}
export const fallbackCenter:Point={lat:8.5241,lng:76.9366}
export const cityCenters:Record<string,Point>={tvm:fallbackCenter,kochi:{lat:9.97,lng:76.28},
 kozhikode:{lat:11.26,lng:75.78},thrissur:{lat:10.52,lng:76.21},kollam:{lat:8.89,lng:76.61}}

export function coordinates(item?:Coordinates):Point|null {
 const lat=Number(item?.latitude),lng=Number(item?.longitude)
 return item?.latitude!=null&&item.latitude!==''&&item.longitude!=null&&item.longitude!==''&&Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180?{lat,lng}:null
}

export function distanceKm(a:Point,b:Point){
 const toRad=Math.PI/180
 const value=Math.sin((b.lat-a.lat)*toRad/2)**2+Math.cos(a.lat*toRad)*Math.cos(b.lat*toRad)*Math.sin((b.lng-a.lng)*toRad/2)**2
 return 12742*Math.asin(Math.sqrt(Math.min(1,value)))
}

export function mapsUrl(item:Coordinates,address:string,directions=false){
 const point=coordinates(item)
 const params=new URLSearchParams({api:'1',[directions?'destination':'query']:point?`${point.lat},${point.lng}`:address})
 if(!point&&item.google_place_id)params.set(directions?'destination_place_id':'query_place_id',item.google_place_id)
 return `https://www.google.com/maps/${directions?'dir':'search'}/?${params}`
}

type Listener={remove():void}
type LatLng={toJSON():Point}
export type MapObject={setCenter(point:Point):void;getCenter?():LatLng|undefined;setZoom(zoom:number):void;getZoom():number|undefined;
 fitBounds(bounds:unknown,padding?:number):void;addListener(event:string,fn:(event?:{latLng?:LatLng})=>void):Listener}
export type Marker={map:MapObject|null;position?:Point|LatLng;addListener(event:string,fn:()=>void):Listener}
type AddressPart={longText:string;shortText?:string;types:string[]}
export type Place={id:string;displayName?:string;formattedAddress?:string;location?:LatLng;addressComponents?:AddressPart[];
 fetchFields(options:{fields:string[]}):Promise<unknown>}
type Maps={importLibrary(name:string):Promise<unknown>;LatLngBounds:new()=>{extend(point:Point):void}}
type MapsWindow=Window&{google?:{maps:Maps};slotInMapsReady?:()=>void;gm_authFailure?:()=>void}
export const browserKey=(import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string|undefined)?.trim()
export const mapId=(import.meta.env.VITE_GOOGLE_MAPS_MAP_ID as string|undefined)?.trim()
export const mapsAuthError='Google Maps could not authorize this site. The address and directions are still available.'
let loading:Promise<Maps>|undefined
let rejected=false

export function loadMaps(){
 const key=browserKey
 if(!key||rejected)return Promise.reject(new Error(key?mapsAuthError:'Interactive maps are unavailable.'))
 const root=window as MapsWindow
 if(loading)return loading
 if(root.google?.maps?.importLibrary)return Promise.resolve(root.google.maps)
 loading=new Promise<Maps>((resolve,reject)=>{
  const script=document.createElement('script')
  const timer=window.setTimeout(fail,18000)
  function fail(){
   window.clearTimeout(timer);script.remove();delete root.slotInMapsReady;loading=undefined
   reject(new Error(rejected?mapsAuthError:'Google Maps did not load. Check your connection or try again later.'))
  }
  root.gm_authFailure=()=>{rejected=true;fail();window.dispatchEvent(new Event('slotin:maps-auth-error'))}
  root.slotInMapsReady=()=>{
   if(!root.google?.maps)return fail()
   window.clearTimeout(timer);delete root.slotInMapsReady;resolve(root.google.maps)
  }
  script.async=true;script.onerror=fail
  script.src='https://maps.googleapis.com/maps/api/js?'+new URLSearchParams({key,loading:'async',callback:'slotInMapsReady',v:'weekly',auth_referrer_policy:'origin'})
  document.head.append(script)
 })
 return loading
}

export type MapLibrary={Map:new(element:HTMLElement,options:Record<string,unknown>)=>MapObject}
export type MarkerLibrary={AdvancedMarkerElement:new(options:Record<string,unknown>)=>Marker}
export type PlacesLibrary={PlaceAutocompleteElement:new(options:Record<string,unknown>)=>HTMLElement}
