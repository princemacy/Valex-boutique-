/* Remplace la barre générée par l'application par la navigation validée.
   Les destinations restent les routes natives VAlex : aucun écran de démonstration. */
(() => {
  'use strict';
  const nav = document.getElementById('tabbar');
  if (!nav) return;

  const icons = {
    accueil: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
    categories: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><circle cx="17.5" cy="17.5" r="3.5"/></svg>',
    videos: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="6" width="14" height="12" rx="2.5"/><path d="m16.5 10.5 5-3v9l-5-3z"/></svg>',
    notif: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8.5 3 8.5H3S6 15 6 8"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/></svg>',
    compte: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7.5" r="4"/><path d="M4.5 21c0-4.2 3.4-7 7.5-7s7.5 2.8 7.5 7"/></svg>'
  };
  const items = [
    {name:'accueil', label:'Akèy', href:'#/', match:s=>s===''},
    {name:'categories', label:'Kategori', href:'#/categories', match:s=>['categories','rayon','recherche','explorer'].includes(s)},
    {name:'videos', label:'Videyo', href:'#/videos', match:s=>s==='videos'},
    {name:'notif', label:'Notifikasyon', href:'#/messages', match:s=>s==='messages'||s==='notifications'},
    {name:'compte', label:'Kont', href:'#/compte', match:s=>!['','categories','rayon','recherche','explorer','videos','messages','notifications'].includes(s)}
  ];

  function segment(){
    return (location.hash.replace(/^#\//,'').split('/')[0].split('?')[0] || '');
  }
  function render(){
    const activeSegment = segment();
    const previousBadge = nav.querySelector('.bellcnt');
    const previousBadgeText = previousBadge ? previousBadge.textContent : '';
    const previousBadgeDisplay = previousBadge ? previousBadge.style.display : 'none';
    if (!nav.querySelector('.vx-nav-list')) {
      nav.innerHTML = '<ul class="vx-nav-list">' + items.map(item =>
        '<li><a class="vx-nav-item" data-nav-name="' + item.name + '" href="' + item.href + '">' +
          '<span class="vx-nav-icon">' + icons[item.name] +
          (item.name === 'notif' ? '<span class="vx-nav-badge bellcnt" style="display:none" aria-label="Notifications non lues"></span>' : '') +
          '</span><span>' + item.label + '</span></a></li>'
      ).join('') + '</ul>';
    }
    nav.dataset.vxNav = 'true';
    nav.setAttribute('aria-label','Navigation principale');
    const currentBadge = nav.querySelector('.bellcnt');
    if (currentBadge && previousBadgeText) {
      currentBadge.textContent = previousBadgeText;
      currentBadge.style.display = previousBadgeDisplay;
    }
    nav.querySelectorAll('.vx-nav-item').forEach(link => {
      const item = items.find(entry => entry.name === link.dataset.navName);
      const active = !!item && item.match(activeSegment);
      if (active) link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    });
  }

  nav.addEventListener('click', event => {
    const link = event.target.closest('.vx-nav-item');
    if (!link) return;
    link.classList.remove('joue');
    void link.offsetWidth;
    link.classList.add('joue');
    if (link.dataset.navName === 'notif') {
      try { sessionStorage.setItem('valex_inb','notif'); } catch (_) {}
      if (location.hash.split('?')[0] === '#/messages') {
        event.preventDefault();
        window.dispatchEvent(new Event('hashchange'));
      }
    }
    window.setTimeout(() => link.classList.remove('joue'), 700);
  });

  const observer = new MutationObserver(() => {
    if (!nav.querySelector('.vx-nav-list')) render();
  });
  observer.observe(nav,{childList:true,subtree:true});
  window.addEventListener('hashchange',render);
  render();
})();
