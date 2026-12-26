(() => {
  "use strict";
  const target = "/#/programme-ambassadeur?access=manage";
  if (location.hash !== target.slice(1)) {
    location.replace("/#/programme-ambassadeur?access=manage");
  }
})();
