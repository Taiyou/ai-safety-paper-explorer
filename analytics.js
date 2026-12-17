/* 閲覧数の計測（任意）。GoatCounter（https://www.goatcounter.com/、Cookieなし）のサイトコードを
   下の CODE に入れると全ページで有効になります。空のままなら何もしません。
   例：サイトのURLが https://ai-safety-jp.goatcounter.com なら CODE = 'ai-safety-jp' */
(function () {
  var CODE = '';
  if (!CODE || location.protocol === 'file:' || /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
  var s = document.createElement('script');
  s.async = true;
  s.src = 'https://gc.zgo.at/count.js';
  s.setAttribute('data-goatcounter', 'https://' + CODE + '.goatcounter.com/count');
  document.head.appendChild(s);
})();
