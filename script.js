/* ── CANVAS PARTICLES ── */
(function () {
  const cv = document.getElementById('bgCanvas');
  const cx = cv.getContext('2d');
  let W, H;
  const resize = () => { W = cv.width = innerWidth; H = cv.height = innerHeight; };
  resize(); window.addEventListener('resize', resize);

  const cols = ['#a78bfa','#06b6d4','#f472b6','#22d3a5'];
  const pts = Array.from({length:60}, () => ({
    x: Math.random() * innerWidth,
    y: Math.random() * innerHeight,
    r: Math.random() * 1.6 + .3,
    vx: (Math.random()-.5) * .25,
    vy: -(Math.random() * .35 + .08),
    c: cols[Math.floor(Math.random()*4)],
    a: Math.random() * .55 + .15,
    life: Math.random(),
    spd: Math.random() * .003 + .001
  }));

  function draw() {
    cx.clearRect(0, 0, W, H);
    // blobs
    [[W*.15,H*.1,W*.45,'rgba(167,139,250,.055)'],[W*.85,H*.8,W*.38,'rgba(6,182,212,.045)'],[W*.5,H*.45,W*.3,'rgba(244,114,182,.035)']].forEach(([bx,by,br,bc])=>{
      const g = cx.createRadialGradient(bx,by,0,bx,by,br);
      g.addColorStop(0,bc); g.addColorStop(1,'transparent');
      cx.fillStyle=g; cx.beginPath(); cx.arc(bx,by,br,0,Math.PI*2); cx.fill();
    });
    pts.forEach(p => {
      p.x+=p.vx; p.y+=p.vy; p.life+=p.spd;
      if(p.y<-8){p.y=H+8;p.x=Math.random()*W;}
      if(p.x<-8)p.x=W+8; if(p.x>W+8)p.x=-8;
      cx.globalAlpha = Math.sin(p.life*Math.PI)*p.a;
      cx.fillStyle=p.c; cx.beginPath(); cx.arc(p.x,p.y,p.r,0,Math.PI*2); cx.fill();
    });
    cx.globalAlpha=1;
    requestAnimationFrame(draw);
  }
  draw();
})();

/* ── SCROLL REVEAL ── */
const io = new IntersectionObserver(entries => {
  entries.forEach(e => { if(e.isIntersecting) e.target.classList.add('visible'); });
}, { threshold: .15 });

document.querySelectorAll('.feat-card, .about-item').forEach(el => io.observe(el));

/* ── DOWNLOAD COUNT (GitHub releases) ── */
(function () {
  var el = document.getElementById('dlCount');
  var wrap = document.getElementById('dlCountWrap');
  if (!el || !wrap) return;
  fetch('https://api.github.com/repos/Cyberkillert/SpotCast/releases?per_page=100')
    .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
    .then(function (rels) {
      var total = 0;
      rels.forEach(function (rel) {
        (rel.assets || []).forEach(function (a) { total += a.download_count || 0; });
      });
      if (total > 0) { el.textContent = total.toLocaleString(); wrap.hidden = false; }
    })
    .catch(function () { /* keep plain "Downloads" link */ });
})();


/* ── MAIN DOWNLOAD: start the APK download without leaving the page ── */
(function () {
  var btn = document.getElementById('mainDl');
  if (!btn) return;
  var label = btn.lastChild;
  btn.addEventListener('click', function (e) {
    e.preventDefault();
    if (btn.dataset.busy) return;
    btn.dataset.busy = '1';
    fetch('https://api.github.com/repos/Cyberkillert/SpotCast/releases/latest')
      .then(function (r) { return r.ok ? r.json() : Promise.reject(); })
      .then(function (rel) {
        var apk = (rel.assets || []).filter(function (a) { return /\.apk$/i.test(a.name); })[0];
        if (!apk) return Promise.reject();
        // Hidden iframe: GitHub serves the file as an attachment, so the browser
        // downloads it and the page stays open.
        var f = document.createElement('iframe');
        f.style.display = 'none';
        f.src = apk.browser_download_url;
        document.body.appendChild(f);
        setTimeout(function () { f.remove(); }, 60000);
      })
      .catch(function () {
        window.open(btn.href, '_blank', 'noopener'); // fallback if no APK found
      })
      .then(function () { delete btn.dataset.busy; });
  });
})();
