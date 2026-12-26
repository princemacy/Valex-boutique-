(() => {
  "use strict";
  const target = "/#/gestion-acces";
  if (location.hash !== target.slice(1)) {
    location.replace(target);
  }
})();
