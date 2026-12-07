import definitions from './vanilla-achievement-definitions.js';
import profiles,{capturedAt} from './public-player-profile-capture.js';

let catalogue;

export function vanillaAchievementCatalogue(){
  if(catalogue)return catalogue;
  const completed=new Map();
  let profileCount=0;
  for(const profile of Object.values(profiles)){
    if(!Array.isArray(profile.advancements))continue;
    profileCount++;
    for(const id of new Set(profile.advancements))completed.set(id,(completed.get(id)??0)+1);
  }
  const items=definitions.map(([id,name,category])=>({
    id:'minecraft:'+id,name,category,completed:completed.get(id)??0
  }));
  catalogue={schemaVersion:1,source:'vanilla_advancements_capture',capturedAt,profileCount,items};
  return catalogue;
}
