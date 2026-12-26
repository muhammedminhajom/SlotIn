import defaults from '../server/settings-defaults.json'

export type Preferences=Omit<typeof defaults,'sports'>&{
 sports:Omit<typeof defaults.sports,'days'|'times'|'maxCost'>&{days:number[];times:string[];maxCost:number|null}
}
export const preferencesDefaults:Preferences=defaults
export type SavedPreferences={ [Section in keyof Preferences]?: Partial<Preferences[Section]> }

export function deviceTimezone(){
 return Intl.DateTimeFormat().resolvedOptions().timeZone||'Asia/Kolkata'
}

export function displayTimezone(automatic?:boolean){
 return automatic===false?'Asia/Kolkata':deviceTimezone()
}
