/* Comportement de la navigation publique VAlex.
   Le HTML est généré par paintTabbar() dans l'application afin qu'aucun
   rendu secondaire ne puisse le remplacer par l'ancienne barre. */
(() => {
  'use strict';
  const nav=document.getElementById('tabbar');
  if(!nav||nav.dataset.vxNavEvents==='true')return;
  nav.dataset.vxNavEvents='true';

  function syncActive(){
    const segment=(location.hash.replace(/^#\\//,'').split('/')[0].split('?')[0]||'');
    const account=['compte','profil','mes-commandes','commande','favoris','adresses','securite-compte','portefeuille','wallet'];
    const categories=['categories','rayon','recherche','explorer','produits','produit','boutique'];
    const active={
      accueil:segment==='',
      categories:categories.includes(segment),
      videos:segment==='videos',
      notif:segment==='messages'||segment==='notifications',
      compte:account.includes(segment)
    };
    nav.querySelectorAll('.vx-nav-item').forEach(link=>{
      if(active[link.dataset.navName])link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    });
  }

  nav.addEventListener('click',event=>{
    const link=event.target.closest('.vx-nav-item');
    if(!link)return;
    link.classList.remove('joue');
    void link.offsetWidth;
    link.classList.add('joue');
    if(link.dataset.navName==='notif'){
      try{sessionStorage.setItem('valex_inb','notif');}catch(_){}
      if(location.hash.split('?')[0]==='#/messages'){
        event.preventDefault();
        window.dispatchEvent(new Event('hashchange'));
      }
    }
    window.setTimeout(()=>link.classList.remove('joue'),700);
  });
  window.addEventListener('hashchange',syncActive);
  syncActive();
})();