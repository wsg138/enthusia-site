import profiles,{capturedAt,advancementTitles} from '../lib/public-player-profile-capture.js';
import banners from '../../public/assets/guild-banner-backup.js';

const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const renderGuild=guild=>({...guild,banner:banners.designs[guild.id.replaceAll('-','')]??null});
const json=(data,status=200)=>Response.json(data,{status,headers:{
  'cache-control':status===200?'public, max-age=300':'no-store'
}});

export function onRequestGet({request}){
  const id=new URL(request.url).searchParams.get('id')?.toLowerCase();
  if(!UUID.test(id??''))return json({error:'invalid_player_id'},400);
  if(!Object.hasOwn(profiles,id))return json({error:'profile_stats_unavailable'},404);
  const profile=profiles[id];
  const advancements=profile.advancements?.map(key=>({key,title:advancementTitles[key]??null}));
  return json({id,capturedAt,...profile,advancements,guilds:profile.guilds.map(renderGuild)});
}
