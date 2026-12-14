import {readGallery} from './gallery-slides.js';

function addFilter(after,name){
  const chip=after.cloneNode(false);
  chip.dataset.value=name;
  chip.textContent=name;
  chip.setAttribute('aria-pressed','false');
  after.after(chip);
}

function addScreenshots(entries){
  const first=document.querySelector('[data-slide="gallery"]');
  const thumbs=document.querySelectorAll('[data-slide-to="gallery"]');
  const all=document.querySelector('[data-switch="gcat"][data-value="*"]');
  if(!entries.length || !first || !thumbs.length || !all)return;
  const slides=document.createDocumentFragment();
  const buttons=document.createDocumentFragment();
  entries.forEach((entry,index)=>{
    const slide=first.cloneNode(false);
    slide.removeAttribute('src');
    slide.classList.toggle('show',index===0);
    slide.dataset.slideSrc=entry.url;
    slide.dataset.label=entry.title;
    slide.dataset.alt=entry.caption;
    slide.alt=entry.title;
    slide.style.objectFit='contain';
    slides.append(slide);

    const thumb=thumbs[0].cloneNode(true);
    thumb.dataset.index=String(index);
    thumb.dataset.value=entry.filter;
    thumb.setAttribute('aria-label',entry.title);
    thumb.setAttribute('aria-pressed',String(index===0));
    thumb.querySelector('img').src=entry.url;
    thumb.querySelector('span').textContent=entry.title;
    buttons.append(thumb);
  });
  thumbs.forEach((thumb,index)=>{
    thumb.dataset.index=String(index+entries.length);
    thumb.setAttribute('aria-pressed','false');
  });
  first.classList.remove('show');
  first.before(slides);
  thumbs[0].before(buttons);
  if(entries.some(entry=>entry.filter==='Community Mapart'))addFilter(all,'Mapart');
  addFilter(all,'Community');
}

async function start(){
  if(!document.documentElement.hasAttribute('data-preview-root')){
    try {
      addScreenshots(await readGallery());
    } catch {
      // Keep the historical gallery interactive when the community feed is unavailable.
    }
  }
  const script=document.createElement('script');
  script.src=new URL('./enthusia.js',import.meta.url).href;
  document.body.append(script);
}
start();
