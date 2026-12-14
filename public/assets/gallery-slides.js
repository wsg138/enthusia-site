const categories=new Map([
  ['COMMUNITY_BUILDS','Builds'],['MAPART','Mapart'],['PVP','Fights'],
  ['BETA_1','Moments'],['BETA_2','Moments'],['BETA_3','Moments'],
]);

function publicImage(item){
  if(!item?.title || !categories.has(item.category))return false;
  if(item.status && item.status!=='APPROVED')return false;
  return /^[a-f0-9-]{36}$/i.test(item.id) && item.imageUrl==='/api/gallery/media/'+item.id;
}

export async function readGallery(request=fetch){
  const response=await request('/api/gallery/submissions',{signal:AbortSignal.timeout(5000)});
  if(!response.ok)return [];
  const {submissions}=await response.json();
  return submissions.filter(publicImage).map(item=>({
    title:item.title,
    url:item.imageUrl,
    caption:[item.description,item.submitterDisplayName && 'Shared by '+item.submitterDisplayName].filter(Boolean).join(' · '),
    filter:'Community '+categories.get(item.category),
  }));
}
