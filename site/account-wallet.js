/* VAlex buyer wallet entry point. The dedicated screen preserves the supplied design. */
const walletUrl="/buyer-wallet.html";
function currentRoute(){return String(location.hash||"").replace(/^#\/?/,"").split(/[/?]/)[0].toLowerCase();}
function openBuyerWallet(){if(location.pathname.endsWith("/buyer-wallet.html"))return;location.assign(walletUrl);}
window.VAlexBuyerWallet={render:openBuyerWallet};
function dispatch(){if(currentRoute()==="portefeuille")openBuyerWallet();}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",dispatch,{once:true});else dispatch();
