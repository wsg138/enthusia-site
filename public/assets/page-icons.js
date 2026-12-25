/* Item icons on pages whose own scripts stay as they were, and News scrolling up to the story you open. */
import { icon } from './page-kit.js';
document.querySelectorAll('[data-mv-pic]').forEach(node => node.replaceWith(icon(node.dataset.mvPic)));
document.querySelector('.news-story-grid')?.addEventListener('click', event => {
  if (!event.target.closest('button.news-story')) return;
  const story = document.querySelector('article.panel.swap'), y = story.getBoundingClientRect().top;
  if (y < 70 || y > innerHeight * 0.6) story.scrollIntoView({ block: 'start' });
});
