import test from 'node:test';
import assert from 'node:assert/strict';

const id='38914673-9fbe-40e1-9a8e-f4161b33e91f';
const item={id,title:'First base',category:'COMMUNITY_BUILDS',description:'<b>Building</b>',
  submitterDisplayName:'Builder',imageUrl:'/api/gallery/media/'+id};

test('main gallery requests the approved submission list across categories',async()=>{
  const {readGallery}=await import('../public/assets/gallery-slides.js');
  const entries=await readGallery(async url=>{
    assert.equal(url,'/api/gallery/submissions');
    return Response.json({submissions:[item]});
  });
  assert.equal(entries.length,1);
  assert.equal(entries[0].caption,'<b>Building</b> · Shared by Builder');
  assert.equal(entries[0].filter,'Community Builds');
});

test('main gallery excludes private or mismatched media and retains category filters',async()=>{
  const {readGallery}=await import('../public/assets/gallery-slides.js');
  const submissions=[{...item,status:'PENDING'},{...item,imageUrl:'/api/gallery/staff/media/'+id},
    {...item,imageUrl:'https://example.com/image'},{...item,category:'MAPART'},{...item,category:'PVP'},
    {...item,category:'BETA_2'}];
  const rows=await readGallery(async()=>Response.json({submissions}));
  assert.deepEqual(rows.map(row=>row.filter),['Community Mapart','Community Fights','Community Moments']);
  assert.deepEqual(await readGallery(async()=>new Response(null,{status:503})),[]);
});
