import { playerSkinUrl } from './player-skin-url.js';
import { releaseHistory } from './release-history.js';
import { changelogEmbed,changelogColor } from './changelog-embed.js?v=redesign-gold';
import { api,el } from './community-dom.js?v=news-receipts';
import { renderMarkup,formattedDate,notice,newsImageSource } from './exact-markup.js?v=news-images-20261103';
import { orderNewsPosts } from './news-order.js';
const page=document.body.dataset.exactPage;
const one=selector=>document.querySelector(selector);
const text=(selector,value)=>{const node=one(selector);if(node)node.textContent=value??'';};
const tags=new Map([['Announcement','tag-red'],['Changelog','tag-dark'],['Event','tag-gold']]);
function clearBindings(node){for(const child of [node,...node.querySelectorAll('*')])for(const attr of [...child.attributes])if(attr.name.startsWith('data-b-')||attr.name.startsWith('data-on-'))child.removeAttribute(attr.name);return node;}
function author(record) {
  const name = record.authorName;
  const image = one('[data-author-name]')?.parentElement?.querySelector('img');
  if (image && !document.documentElement.hasAttribute('data-preview-root')) {
    // Historical News records store the staff byline. The roster lists Fain's Minecraft account as FainNeito.
    const skinName = name === 'Fain' && record.authorRank === 'Founder' ? 'FainNeito' : name;
    image.hidden = !skinName;
    if (skinName) image.src = playerSkinUrl(skinName,40);
  }
  text('[data-author-name]', name ?? 'Staff');
  text('[data-author-rank]', record.authorRank ?? 'Staff');
}
function setCover(url){const image=one('[data-news-cover]');if(!image)return;image.hidden=!url;if(url)image.src=newsImageSource(url);else image.removeAttribute('src');}
function cardExcerpt(body, title) {
  let inCode = false;
  for (const line of String(body || '').split('\n')) {
    if (line.trim().startsWith('```')) { inCode = !inCode; continue; }
    if (inCode || /^\s*(?:#{1,3} |!\[|$)/.test(line)) continue;
    const text = line.trim().replace(/^(?:[-*>] |\d+\. |-# )/, '')
      .replace(/\|\|.*?\|\|/g, '…').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/(\*\*|__|~~|`|\*|_)(.+?)\1/g, '$2');
    if (text && text !== title) return text;
  }
  return '';
}
function storyCover(url, lead) {
  const cover = el('img', {class:'news-story-cover', alt:'', loading:lead ? 'eager' : 'lazy'});
  cover.addEventListener('error', () => cover.remove(), {once:true});
  cover.src = newsImageSource(url);
  return cover;
}
function storyCard(post, row, embedded, lead) {
  const card = embedded ? row : el('a', {href:'/news/' + encodeURIComponent(post.slug) + location.search});
  card.className = 'postbtn news-story';
  const [tag, title, byline] = row.children;
  const copy = el(embedded ? 'span' : 'div', {class:'news-story-copy'}, [tag, title]);
  title.className = 'news-story-title';
  const excerpt = cardExcerpt(post.body, post.title);
  if (excerpt) copy.append(el(embedded ? 'span' : 'p', {class:'news-story-excerpt', text:excerpt}));
  copy.append(byline);
  card.replaceChildren(copy);
  if (post.image) card.prepend(storyCover(post.image, lead));
  return card;
}
async function reader(){
  const embedded=document.documentElement.hasAttribute('data-preview-root');
  if(location.hash==='#changelog-title'){
    const url=new URL(location.href);
    url.hash='news-title';
    history.replaceState(null,'',url);
  }
  if(!embedded && location.hash && !['#main-content','#news-title','#site-nav','#release-history-title'].includes(location.hash)){
    let legacy;
    try { legacy=decodeURIComponent(location.hash.slice(1)); } catch { legacy=''; }
    if(/^[A-Za-z0-9_.:-]{1,80}$/.test(legacy) && !['.','..'].includes(legacy)){
      location.replace('/news/'+encodeURIComponent(legacy));
      return;
    }
  }
  const template=one('#news-row-template'),panel=one('article.panel.swap'),list=template.parentElement.firstElementChild;let posts=[],selected=null,category='All',order='newest';
  const params=new URLSearchParams(location.search);
  if(tags.has(params.get('category')))category=params.get('category');
  if(params.get('order')==='oldest')order='oldest';
  const historyView=releaseHistory(one('[data-release-history]'));
  function syncFilters(){
    const url=new URL(location.href);
    for(const [key,value,base] of [['category',category,'All'],['order',order,'newest']]){
      if(value===base)url.searchParams.delete(key);else url.searchParams.set(key,value);
    }
    history.replaceState(null,'',url);
    for(const button of document.querySelectorAll('[data-on-click^="pickK"]'))button.setAttribute('aria-pressed',String(button.dataset.onClick.slice(5)===category));
    for(const button of document.querySelectorAll('[data-news-order]'))button.setAttribute('aria-pressed',String(button.dataset.newsOrder===order));
    historyView(category,order);
  }
  const feedback=el('p',{class:'exact-status',role:'status',text:'Loading posts...'});list.append(feedback);panel.hidden=true;
  function choose(post){
    selected=post;panel.hidden=false;
    text('[data-b-text="postTitle"]',post.title);text('[data-b-text="postCat"]',post.category);text('[data-b-text="postDate"]',formattedDate(post.date));
    const tag=one('[data-b-class="tag {{postTag}}"]');tag.className='tag '+(tags.get(post.category)??'tag-dark');
    author(post);setCover(post.image);renderMarkup(one('[data-b-blocks="blocks"]'),post.body);
    for(const row of list.querySelectorAll('.postbtn'))row.setAttribute('aria-pressed',String(row.dataset.slug===post.slug));
    history.replaceState(null,'','#'+encodeURIComponent(post.slug));
  }
  function draw(){
    const items=orderNewsPosts(posts.filter(post=>category==='All'||post.category===category),order);
    list.replaceChildren(...items.map((post,index)=>{
      const row=clearBindings(template.content.firstElementChild.cloneNode(true));row.className='postbtn';row.dataset.slug=post.slug;row.setAttribute('aria-pressed',String(selected?.slug===post.slug));
      row.children[0].className='tag '+(tags.get(post.category)??'tag-dark');row.children[0].textContent=post.category;row.children[1].textContent=post.title;row.children[2].textContent=formattedDate(post.date)+' - '+(post.authorName??'Staff');
      const card=storyCard(post,row,embedded,index===0);
      if(embedded)card.addEventListener('click',()=>choose(post));
      return card;
    }));
    if(!items.length){list.append(el('p',{class:'exact-status',text:'No published posts in this category.'}));panel.hidden=true;}
    else if(embedded && !items.some(post=>post.slug===selected?.slug))choose(items[0]);
  }
  for(const node of document.querySelectorAll('[data-on-click^="pickK"]'))node.addEventListener('click',()=>{category=node.dataset.onClick.slice(5);syncFilters();draw();});
  for(const button of document.querySelectorAll('[data-news-order]'))button.addEventListener('click',()=>{order=button.dataset.newsOrder;syncFilters();draw();});
  syncFilters();
  const copy=[...panel.querySelectorAll('button')].find(node=>node.textContent.includes('Copy link'));copy?.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(new URL('#'+encodeURIComponent(selected.slug),location.href).href);notice('Post link copied.');}catch{notice('Copy the address from your browser.');}});
  try{posts=(await api('news')).items;selected=embedded?posts.find(post=>post.slug===decodeURIComponent(location.hash.slice(1)))??null:null;draw();if(selected)choose(selected);}catch(error){feedback.textContent=error.message;}
}
function newsSlug(title){return title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,60);}
async function editor(){
  const title=one('[data-on-change="setTitle"]'),body=one('[data-on-change="setDraft"]'),preview=one('[data-b-blocks="blocks"]'),pin=one('[data-on-change="togPin"]'),ping=one('[data-on-change="togPing"]');
  let category='Announcement',slug='',revision=0,cover='',uploading=0;const message=one('[data-b-class="swap {{sentShow}}"]');message.hidden=true;
  const summary=one('#discord-summary'), delivery=one('[data-discord-status]'), retry=one('[data-discord-retry]');
  const labels={
    pending:'Queued for Discord.', processing:'Sending to Discord.', sent:'Discord confirmed this saved revision.',
    earlier_revision:'Discord confirmed an earlier revision. This update was not sent. For a separate release, start a new post.',
    legacy_receipt:'Discord confirmed a past send for this URL. The saved receipt cannot verify this revision. Check the channel before posting again.',
    outdated:'The previous Discord request is out of date. Review this post and select Discord when publishing to request delivery.',
    unconfigured:'The channel webhook needs configuration. Retry after it is set.',
    rejected:'Discord rejected the message. Check the webhook, then retry.',
    uncertain:'Delivery is unconfirmed. Check the Discord channel before taking further action.',
    status_unavailable:'Delivery status is unavailable. Reopen this post to check.'
  };
  let copiedFrom='';
  function showAddress(){
    one('[data-news-existing]').hidden=!slug;
    text('[data-news-address]', '/news/'+slug);
  }
  function postSlug(){
    if(slug)return slug;
    const candidate=newsSlug(title.value)||'post-'+Date.now();
    return candidate===copiedFrom ? candidate+'-'+Date.now() : candidate;
  }
  one('[data-news-copy]').addEventListener('click',()=>{
    copiedFrom=slug;
    slug='';revision=0;
    ping.checked=false;pin.checked=false;everyone.checked=false;rolePing.checked=false;
    showDelivery(null);showAddress();
    history.replaceState(null,'',location.pathname);
    message.hidden=false;
    message.textContent='New unsaved post. The original is unchanged. Review the title, summary and notification settings before publishing.';
    title.focus();draw();
  });
  function showDelivery(status) {
    delivery.textContent=labels[status]??'';
    delivery.hidden=!delivery.textContent;
    retry.hidden=!['pending','unconfigured','rejected'].includes(status);
  }
  retry.addEventListener('click',async()=>{
    retry.disabled=true;
    try { showDelivery((await api('admin/discord-delivery/news/'+encodeURIComponent(slug),{method:'POST'})).status); }
    catch { showDelivery('status_unavailable'); }
    finally { retry.disabled=false; }
  });
  const everyone=one('[data-ping-everyone]');
  const rolePing=one('[data-ping-role]');
  let publisherAvatar;
  function mentionOption(control,container,applies){
    one(container).hidden=!applies;
    control.disabled=!applies;
    if(!applies)control.checked=false;
  }
  let publisherName = 'Staff';
  function drawDiscord() {
    mentionOption(everyone,'[data-everyone-option]',ping.checked && category==='Announcement');
    mentionOption(rolePing,'[data-changelog-ping]',ping.checked && category==='Changelog');
    one('[data-discord-options]').hidden=!ping.checked;
    if(!ping.checked)return;
    text('[data-discord-brand]','✦ ENTHUSIA SMP · '+(category==='Changelog'?'CHANGELOG':'ANNOUNCEMENT'));
    text('[data-discord-title]',title.value);
    const description=one('[data-discord-description]'), footer=one('[data-discord-footer]');
    const changelog=category==='Changelog';
    description.closest('article').style.borderLeftColor=changelog?changelogColor:'#b3201a';
    text('label[for="discord-summary"]',changelog?'Discord introduction (optional)':'Discord summary');
    footer.hidden=!changelog;
    one('[data-discord-post-link]').hidden=changelog;
    if(changelog){
      const embed=changelogEmbed({title:title.value,slug:slug||newsSlug(title.value),body:body.value,discordSummary:summary.value,authorName:publisherName},publisherAvatar);
      renderMarkup(description,embed.description);
      text('[data-discord-byline]',embed.footer.text);
      const icon=footer.querySelector('img');
      icon.hidden=!embed.footer.icon_url;
      if(embed.footer.icon_url)icon.src=embed.footer.icon_url;
    }else{description.textContent=summary.value;}
    const img=one('[data-discord-cover]');
    img.hidden=!cover;
    if(cover)img.src=newsImageSource(cover);
    else img.removeAttribute('src');
  }
  ping.addEventListener('change',drawDiscord);
  summary.addEventListener('input',drawDiscord);
  function draw(){drawDiscord();text('[data-b-text="title"]',title.value);text('[data-b-text="cat"]',category);text('[data-b-text="charCount"]',body.value.length+' characters');setCover(cover);one('[data-news-remove-cover]').hidden=!cover;renderMarkup(preview,body.value);one('[data-b-class="tag {{postTag}}"]')?.setAttribute('class','tag '+tags.get(category));one('[data-b-class="tag tag-gold {{pinShow}}"]')?.toggleAttribute('hidden',!pin.checked);}
  for(const node of document.querySelectorAll('[data-on-click^="pickC"]'))node.addEventListener('click',()=>{category=node.dataset.onClick.slice(5);for(const option of node.parentElement.children)option.setAttribute('aria-pressed',String(option===node));draw();});
  one('[data-on-click="pickCAnnouncement"]').setAttribute('aria-pressed','true');title.addEventListener('input',draw);body.addEventListener('input',draw);pin.addEventListener('change',draw);
  const wraps=new Map([['wrapB','**'],['wrapI','*'],['wrapU','__'],['wrapS','~~'],['wrapC','`'],['wrapSp','||']]),prefixes=new Map([['lineH','# '],['lineL','- '],['lineQ','> '],['lineSub','-# ']]);
  for(const node of document.querySelectorAll('[data-on-click]')){
    const action=node.dataset.onClick;
    if(wraps.has(action))node.addEventListener('click',()=>{const token=wraps.get(action),a=body.selectionStart,b=body.selectionEnd;body.setRangeText(token+body.value.slice(a,b)+token,a,b,'select');body.focus();draw();});
    if(prefixes.has(action))node.addEventListener('click',()=>{const at=body.value.lastIndexOf('\n',body.selectionStart-1)+1;body.setRangeText(prefixes.get(action),at,at,'end');body.focus();draw();});
  }
  const mediaStatus=one('[data-news-media-status]'),dialog=one('[data-news-preview-dialog]');
  one('[data-news-full-preview]').addEventListener('click',()=>{
    const panel=preview.closest('article').cloneNode(true);panel.querySelector('p')?.remove();
    panel.querySelector('[data-b-class="tag tag-gold {{pinShow}}"]')?.remove();
    const categoryTag=panel.querySelector('[data-b-text="cat"]')?.parentElement;
    categoryTag?.parentElement?.append(el('span',{text:formattedDate(new Date().toISOString()),style:'color:var(--muted)'}));
    one('[data-news-preview-content]').replaceChildren(panel);dialog.showModal();
  });
  one('[data-news-preview-close]').addEventListener('click',()=>dialog.close());
  one('[data-news-remove-cover]').addEventListener('click',()=>{cover='';draw();});
  async function prepareImage(file){
    if(file.type==='image/gif'){
      if(file.size>8*1024*1024)throw new Error('Choose a GIF of 8 MB or less.');
      return file;
    }
    if(!['image/png','image/jpeg'].includes(file.type)||file.size>16*1024*1024)throw new Error('Choose a PNG or JPEG under 16 MB, or a GIF up to 8 MB.');
    let image;
    try { image=await createImageBitmap(file); }
    catch { throw new Error('Unable to read this image. Export it as a PNG or JPEG and try again.'); }
    try {
      const {width,height}=image;
      if(!width||!height||width*height>40*1000*1000)throw new Error('Image dimensions are too large.');
      const scale=Math.min(1,2048/Math.max(width,height)),canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
      canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,file.type,.9));if(!blob||blob.size>8*1024*1024)throw new Error('Image is too large to upload.');return blob;
    } finally { image.close(); }
  }
  for(const [buttonSelector,inputSelector,isCover] of [['[data-news-add-image]','[data-news-image-file]',false],['[data-news-add-cover]','[data-news-cover-file]',true]]){
    const button=one(buttonSelector),input=one(inputSelector);button.addEventListener('click',()=>input.click());
    input.addEventListener('change',async()=>{const file=input.files?.[0];if(!file)return;uploading+=1;button.disabled=true;mediaStatus.textContent='Uploading image…';try{
      const image=await prepareImage(file),response=await fetch('/api/community/admin/news-media',{method:'POST',headers:{'Content-Type':image.type},body:image});const result=await response.json();if(!response.ok)throw new Error(result.error||'Image upload failed.');
      if(isCover)cover=result.url;else{const alt=file.name.replace(/\.[^.]+$/,'').replace(/[\][\n\r]/g,' ').slice(0,160);const insertion='\n!['+alt+']('+result.url+')\n';body.setRangeText(insertion,body.selectionStart,body.selectionEnd,'end');}mediaStatus.textContent='Image added.';draw();
    }catch(error){mediaStatus.textContent=error.message||'Image upload failed.';}finally{uploading-=1;button.disabled=false;input.value='';}});
  }
  async function save(state){
    if(uploading){mediaStatus.textContent='Wait for the image upload to finish.';return;}
    if(state==='published' && ping.checked && category!=='Changelog' && !summary.value.trim()){
      summary.focus();summary.setCustomValidity('Enter a short summary for Discord.');summary.reportValidity();summary.setCustomValidity('');return;
    }
    const controls=[...document.querySelectorAll('main button')],disabled=controls.map(node=>node.disabled);controls.forEach(node=>node.disabled=true);
    try{
      const safeSlug=postSlug();
      const record=await api('admin/news',{method:'POST',body:JSON.stringify({kind:'news',slug:safeSlug,title:title.value,body:body.value,image:cover,category,discordSummary:summary.value,announce:state==='published'&&ping.checked,pingEveryone:everyone.checked,pingChangelogRole:rolePing.checked,status:state,revision,date:new Date().toISOString(),pinned:pin.checked})});
      slug=record.slug;revision=record.revision;message.hidden=false;message.textContent=state==='published'?'Published to News.':'Draft saved.';
      showAddress();showDelivery(record.discordDelivery);
      history.replaceState(null,'','?slug='+encodeURIComponent(slug));
    }catch(error){message.hidden=false;message.textContent=error.message;}finally{controls.forEach((node,index)=>node.disabled=disabled[index]);}
  }
  one('[data-on-click="publish"]').addEventListener('click',()=>save('published'));
  const draft=[...document.querySelectorAll('main button')].find(node=>node.textContent==='Save draft');draft?.addEventListener('click',()=>save('draft'));
  try{
    const session=await api('admin/session');publisherName=session.name;publisherAvatar=session.avatarUrl;author({authorName:session.name,authorRank:session.rank});
    const records=await api('admin/news'),requested=new URLSearchParams(location.search).get('slug');
    const record=records.items.find(item=>item.slug===requested)??(document.documentElement.hasAttribute('data-preview-root')?records.items[0]:null);
    if(record){summary.value=record.discordSummary??'';title.value=record.title;body.value=document.documentElement.hasAttribute('data-preview-root')&&!requested?records.editorDraft??record.body:record.body;category=record.category;slug=record.slug;revision=record.revision;cover=record.image??'';pin.checked=document.documentElement.hasAttribute('data-preview-root')&&!requested||record.pinned===true;ping.checked=document.documentElement.hasAttribute('data-preview-root');for(const option of document.querySelectorAll('[data-on-click^="pickC"]'))option.setAttribute('aria-pressed',String(option.dataset.onClick==='pickC'+category));}
    if(record && !document.documentElement.hasAttribute('data-preview-root')){
      showAddress();
      try { showDelivery((await api('admin/discord-delivery/news/'+encodeURIComponent(slug))).status); }
      catch { showDelivery('status_unavailable'); }
    }
    one('[data-news-add-image]').disabled=false;one('[data-news-add-cover]').disabled=false;
  }catch(error){message.hidden=false;message.textContent='Publishing requires an authorized staff account. '+error.message;mediaStatus.textContent='Sign in with an authorized staff account to upload images.';one('[data-on-click="publish"]').disabled=true;if(draft)draft.disabled=true;}
  draw();
}
(page==='news'?reader():editor()).catch(error=>notice(error.message));
