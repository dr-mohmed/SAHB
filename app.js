'use strict';

/* ============================================================
   سحب — موقع تحميل فيديوهات ثابت (من غير سيرفر خاص بيه)
   كل الطلبات بتروح لخدمات عامة بتسمح بالـCORS من المتصفح.
   ============================================================ */

const CFG = {
  tikwm: 'https://www.tikwm.com/api/',
  fxtwitter: 'https://api.fxtwitter.com',
  cobalt: [
    'https://cobaltapi.cjs.nz'
  ],
  jina: 'https://r.jina.ai/'
};

const $ = (s, r) => (r || document).querySelector(s);
const input = $('#url');
const hint = $('#hint');
const goBtn = $('#goBtn');
const pasteBtn = $('#pasteBtn');
const rail = $('#rail');
const result = $('#result');
const goLabel = $('.label', goBtn);

/* ---------- أدوات ---------- */

class AppError extends Error {
  constructor(message, hintText) { super(message); this.hintText = hintText || ''; }
}

function setHint(text, kind) {
  hint.textContent = text || '';
  hint.className = 'hint' + (kind ? ' ' + kind : '');
}

function busy(on) {
  goBtn.classList.toggle('busy', on);
  goBtn.disabled = on;
  rail.classList.toggle('on', on);
  if (on) goLabel.textContent = 'بندوّر…'; else goLabel.textContent = 'هات الفيديو';
}

async function getJson(url, ms, opts) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms || 20000);
  try {
    const r = await fetch(url, Object.assign({ signal: c.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }, opts || {}));
    const text = await r.text();
    let data = null;
    try { data = JSON.parse(text); } catch (e) { /* مش JSON */ }
    if (!r.ok) {
      const err = new AppError('السيرفر مردّش على الطلب (' + r.status + ').');
      err.status = r.status; err.body = data || text.slice(0, 200);
      throw err;
    }
    if (!data) throw new AppError('رد غير مفهوم من السيرفر.');
    return data;
  } catch (e) {
    if (e.name === 'AbortError') throw new AppError('السيرفر اتأخر في الرد. جرّب تاني.');
    if (e instanceof AppError) throw e;
    throw new AppError('مش قادر أوصل للسيرفر. اتأكد من النت وجرّب تاني.');
  } finally { clearTimeout(t); }
}

function fmtSize(b) {
  if (!b || b < 0) return '';
  const mb = b / 1048576;
  if (mb >= 1) return mb.toFixed(mb >= 10 ? 0 : 1).replace(/\.0$/, '') + ' ميجا';
  return Math.max(1, Math.round(b / 1024)) + ' كيلو';
}
function fmtDur(s) {
  if (!s) return '';
  s = Math.round(s);
  const m = Math.floor(s / 60), x = s % 60;
  return m ? m + ':' + String(x).padStart(2, '0') : x + ' ثانية';
}
function safeName(name, fallback) {
  let n = (name || fallback || 'file').toString().replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim();
  if (n.length > 110) {
    const dot = n.lastIndexOf('.');
    const ext = dot > 0 ? n.slice(dot) : '';
    n = n.slice(0, 100) + ext;
  }
  return n;
}
function abs(p, base) {
  if (!p) return '';
  if (/^https?:/i.test(p)) return p;
  if (p.startsWith('//')) return 'https:' + p;
  return base + (p.startsWith('/') ? '' : '/') + p;
}

/* ---------- التعرف على اللينك ---------- */

function normalize(raw) {
  let s = (raw || '').trim();
  if (!s) return null;
  s = s.replace(/^[<"'(\s]+|[>"')\s]+$/g, '');
  if (!/^https?:\/\//i.test(s)) {
    if (/^[\w-]+(\.[\w-]+)+([\/?#].*)?$/.test(s)) s = 'https://' + s;
    else return null;
  }
  try { return new URL(s); } catch (e) { return null; }
}

function detect(u) {
  const h = u.hostname.toLowerCase().replace(/^(www|m|mobile|vt|vm)\./, '');
  if (h === 'youtu.be' || h === 'youtube.com' || h === 'music.youtube.com' || h === 'youtube-nocookie.com')
    return { kind: 'youtube', url: u };
  if (h === 'tiktok.com' || h.endsWith('.tiktok.com')) return { kind: 'tiktok', url: u };
  if (h === 'x.com' || h === 'twitter.com' || h === 't.co' || h === 'fixupx.com' || h === 'fxtwitter.com' || h === 'vxtwitter.com')
    return { kind: 'x', url: u };
  if (h === 'instagram.com' || h === 'instagr.am' || h === 'ddinstagram.com') return { kind: 'instagram', url: u };
  if (h === 'facebook.com' || h === 'fb.watch' || h === 'fb.com' || h === 'm.facebook.com') return { kind: 'facebook', url: u };
  if (h === 'reddit.com' || h === 'redd.it' || h.endsWith('.reddit.com')) return { kind: 'reddit', url: u };
  if (/\.(mp4|m4v|mov|webm|mkv|mp3|m4a|aac|ogg|wav|jpe?g|png|gif)$/i.test(u.pathname)) return { kind: 'direct', url: u };
  return { kind: 'other', url: u };
}

/* ---------- تيك توك ---------- */

async function resolveTikTok(u) {
  let lastErr = null;
  try {
    const d = await getJson(CFG.tikwm + '?url=' + encodeURIComponent(u.toString()) + '&hd=1', 25000);
    if (d.code === 0 && d.data) return mapTikwm(d.data);
    if (d.code === -1) {
      const msg = String(d.msg || '');
      if (/parsing|invalid|url/i.test(msg)) throw new AppError('اللينك ده مش لينك فيديو تيك توك صحيح.');
      throw new AppError('تيك توك مش راضي يدّي الفيديو ده.');
    }
    throw new AppError('تيك توك مش راضي يدّي الفيديو ده (يمكن مقفول أو محتاج تسجيل دخول).');
  } catch (e) { lastErr = e; }

  // بديل: سيرفر كوبالت
  try { return await resolveCobalt(u, 'تيك توك'); } catch (e) { /* نكمّل بالخطأ الأول */ }
  throw lastErr || new AppError('مش قادر أجيب الفيديو ده من تيك توك.');
}

function mapTikwm(x) {
  const items = [];
  const video = abs(x.hdplay || x.play || x.wmplay, 'https://www.tikwm.com');
  if (video) {
    items.push({
      url: video,
      filename: safeName('tiktok_' + (x.id || Date.now()) + '.mp4'),
      label: x.hdplay ? 'الفيديو — أعلى جودة' : 'الفيديو',
      note: [fmtDur(x.duration), fmtSize(x.hd_size || x.size)].filter(Boolean).join(' · '),
      kind: 'video'
    });
  }
  if (x.music) {
    items.push({
      url: abs(x.music, 'https://www.tikwm.com'),
      filename: safeName('tiktok_' + (x.id || Date.now()) + '_audio.mp3'),
      label: 'الصوت بس',
      note: 'MP3',
      kind: 'audio'
    });
  }
  (x.images || []).forEach((img, i) => items.push({
    url: abs(img, 'https://www.tikwm.com'),
    filename: safeName('tiktok_' + (x.id || Date.now()) + '_' + (i + 1) + '.jpg'),
    label: 'صورة ' + (i + 1),
    note: 'من البوست',
    kind: 'image'
  }));
  if (!items.length) throw new AppError('مفيش ملف في البوست ده.');
  return {
    title: (x.title || '').slice(0, 140),
    author: x.author && x.author.unique_id ? '@' + x.author.unique_id : 'تيك توك',
    thumb: abs(x.origin_cover || x.cover, 'https://www.tikwm.com'),
    items
  };
}

/* ---------- إكس / تويتر ---------- */

async function resolveX(u) {
  const m = u.pathname.match(/\/status(?:es)?\/(\d+)/);
  if (!m) throw new AppError('اللينك ده مش بوست إكس صحيح.', 'افتح البوست، دوس «مشاركة ← نسخ اللينك»، وبعدين الصقه هنا.');
  const id = m[1];

  // أكتر من مصدر، ولو الكل فشل بنقول الحقيقة من غير تخمين
  try { const a = await xViaFxtwitter(id); if (a) return a; } catch (e) { /* المصدر التاني */ }
  try { const b = await xViaVxtwitter(id); if (b) return b; } catch (e) { /* المصدر التالت */ }
  try { return await resolveCobalt(u, 'إكس'); } catch (e) { /* مفيش */ }

  throw new AppError('مش قادر أجيب البوست ده.', 'اتأكد إن اللينك صح وإن الحساب مش مقفول ولا محظور، وبعدين جرّب تاني.');
}

async function xViaFxtwitter(id) {
  const d = await getJson(CFG.fxtwitter + '/i/status/' + id, 18000);
  if (!d || d.code !== 200 || !d.tweet) {
    const err = new AppError('البوست ده مش موجود أو الحساب مقفول.');
    err.status = d && d.code === 404 ? 404 : 0;
    throw err;
  }
  const t = d.tweet;
  const media = t.media || {};
  const videos = (media.videos || []).filter((v) => v && v.url);
  const photos = (media.photos || []).filter((p) => p && p.url);
  const items = [];
  videos.forEach((v, i) => items.push({
    url: v.url,
    filename: safeName('x_' + id + (videos.length > 1 ? '_' + (i + 1) : '') + '.mp4'),
    label: videos.length > 1 ? 'فيديو ' + (i + 1) : 'الفيديو',
    note: [fmtDur(v.duration), v.width && v.height ? v.width + '×' + v.height : ''].filter(Boolean).join(' · '),
    kind: 'video'
  }));
  photos.forEach((p, i) => items.push({
    url: p.url,
    filename: safeName('x_' + id + '_' + (i + 1) + '.jpg'),
    label: 'صورة ' + (i + 1), note: '', kind: 'image'
  }));
  if (!items.length) return null;
  return {
    title: (t.text || '').slice(0, 140),
    author: t.author && t.author.screen_name ? '@' + t.author.screen_name : 'إكس',
    thumb: videos[0] ? videos[0].thumbnail_url : photos[0].url,
    items
  };
}

async function xViaVxtwitter(id) {
  const d = await getJson('https://api.vxtwitter.com/i/status/' + id, 18000);
  if (!d || d.error || !d.tweetID) return null;
  const ext = Array.isArray(d.media_extended) ? d.media_extended : [];
  const items = [];
  ext.forEach((m, i) => {
    if (!m || !m.url) return;
    const isImg = m.type === 'image';
    const w = m.size && m.size.width, h = m.size && m.size.height;
    items.push({
      url: m.url,
      filename: safeName('x_' + id + (ext.length > 1 ? '_' + (i + 1) : '') + (isImg ? '.jpg' : '.mp4')),
      label: isImg ? 'صورة ' + (i + 1) : (ext.length > 1 ? 'فيديو ' + (i + 1) : 'الفيديو'),
      note: [fmtDur(m.duration_millis ? m.duration_millis / 1000 : 0), w && h ? w + '×' + h : ''].filter(Boolean).join(' · '),
      kind: isImg ? 'image' : 'video'
    });
  });
  if (!items.length && Array.isArray(d.mediaURLs)) {
    d.mediaURLs.forEach((url, i) => {
      const isImg = /\.(jpe?g|png)$/i.test(url);
      items.push({
        url,
        filename: safeName('x_' + id + (d.mediaURLs.length > 1 ? '_' + (i + 1) : '') + (isImg ? '.jpg' : '.mp4')),
        label: isImg ? 'صورة ' + (i + 1) : 'فيديو ' + (i + 1),
        note: '', kind: isImg ? 'image' : 'video'
      });
    });
  }
  if (!items.length) return null;
  const v = ext.find((m) => m && m.thumbnail_url);
  return {
    title: (d.text || '').slice(0, 140),
    author: d.user_screen_name ? '@' + d.user_screen_name : 'إكس',
    thumb: v ? v.thumbnail_url : (items[0].kind === 'image' ? items[0].url : ''),
    items
  };
}

/* ---------- إنستجرام ---------- */

async function resolveInstagram(u) {
  const target = u.toString().split('?')[0];
  let err1 = null, err2 = null;
  try {
    const out = await resolveCobalt(new URL(target), 'إنستجرام');
    out.enrich = () => igMeta(target);
    return out;
  } catch (e) { err1 = e; }
  try { return await instagramViaHtml(target); } catch (e) { err2 = e; }

  // لو الخطأ من قراءة الصفحة نفسها بيقول حاجة مفيدة، نستعمله
  if (err2 && /مش موجود|الألبوم|مش قادر أوصل لفيديو/.test(err2.message)) throw err2;
  if (err1 && /خاص|معمّر/.test(err1.message)) throw err1;
  throw new AppError('مش قادر أحمّل الفيديو ده من إنستجرام.', 'اتأكد إن البوست عام ومش محذوف وإن اللينك صح. الحسابات الخاصة ما بتتحملش.');
}

async function igMeta(target) {
  try {
    const html = await igHtml(target);
    const og = html.match(/<meta property="og:title" content="([^"]*)"/);
    const ogImg = html.match(/<meta property="og:image" content="([^"]*)"/);
    return {
      title: og ? igClean(og[1]).slice(0, 140) : '',
      thumb: ogImg ? igClean(ogImg[1]) : ''
    };
  } catch (e) { return null; }
}

function igClean(s) {
  const t = s.replace(/\\\//g, '/').replace(/\\u0026/g, '&').replace(/\\u003D/g, '=').replace(/\\u00253D/g, '%3D');
  try {
    const ta = document.createElement('textarea');
    ta.innerHTML = t;
    return ta.value;
  } catch (e) { return t; }
}
function igFirstVideo(html) {
  const i = html.indexOf('"video_versions":');
  if (i === -1) return '';
  const seg = html.slice(i, i + 20000);
  const m = seg.match(/"url":"(https:[^"]+?)"/);
  return m ? igClean(m[1]) : '';
}
function igCarouselCodes(html) {
  const out = [];
  const re = /"__typename":"XIGPolarisVideoMedia"[\s\S]{0,2500}?"code":"([A-Za-z0-9_-]+)"/g;
  let m;
  while ((m = re.exec(html)) && out.length < 6) if (out.indexOf(m[1]) === -1) out.push(m[1]);
  return out;
}
async function igHtml(target) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 45000);
  try {
    const r = await fetch(CFG.jina + target, {
      signal: c.signal, credentials: 'omit',
      headers: { 'X-Respond-With': 'html' }
    });
    if (r.status === 429) throw new AppError('الخدمة مشغولة دلوقتي. استنى دقيقة وجرّب تاني.');
    if (!r.ok) throw new AppError('إنستجرام مش بيرد على اللينك ده (' + r.status + ').');
    return await r.text();
  } catch (e) {
    if (e.name === 'AbortError') throw new AppError('إنستجرام اتأخر في الرد. جرّب تاني.');
    throw e;
  } finally { clearTimeout(t); }
}
async function instagramViaHtml(target) {
  const html = await igHtml(target);
  const code = (target.match(/\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/) || [])[1] || String(Date.now());
  const items = [];
  const direct = igFirstVideo(html);
  if (direct) {
    items.push({
      url: direct, filename: safeName('instagram_' + code + '.mp4'),
      label: 'الفيديو', note: '', kind: 'video'
    });
  } else {
    const codes = igCarouselCodes(html);
    for (let i = 0; i < codes.length; i++) {
      try {
        const child = await igHtml('https://www.instagram.com/reel/' + codes[i] + '/');
        const v = igFirstVideo(child);
        if (v) items.push({
          url: v, filename: safeName('instagram_' + codes[i] + '.mp4'),
          label: codes.length > 1 ? 'فيديو ' + (items.length + 1) : 'الفيديو',
          note: '', kind: 'video'
        });
      } catch (e) { /* نكمّل */ }
    }
  }
  if (!items.length) {
    if (/isn't available|Sorry, this page|page not found/i.test(html))
      throw new AppError('البوست ده مش موجود أو اتشال من إنستجرام.');
    if (/"carousel_media_count"|carousel_container/.test(html))
      throw new AppError('الألبوم ده فيه صور بس، مفيش فيديو أحمّله.');
    throw new AppError('مش قادر أوصل لفيديو البوست ده. لو الحساب خاص، لازم يكون عام.');
  }
  const og = html.match(/<meta property="og:title" content="([^"]*)"/);
  const ogImg = html.match(/<meta property="og:image" content="([^"]*)"/);
  return {
    title: og ? igClean(og[1]).slice(0, 140) : '',
    author: 'إنستجرام',
    thumb: ogImg ? igClean(ogImg[1]) : '',
    items
  };
}

/* ---------- كوبالت (لينكات مش مباشرة) ---------- */

function cobaltMsg(code) {
  const c = String(code || '');
  if (c.includes('youtube')) return 'يوتيوب محتاج تسجيل دخول، فمش شغال من هنا.';
  if (c.includes('auth') || c.includes('jwt')) return 'السيرفر رافض الطلب دلوقتي.';
  if (c.includes('rate')) return 'الطلبات كتيرة على السيرفر. استنى دقيقة وجرّب تاني.';
  if (c.includes('link.invalid') || c.includes('invalid')) return 'اللينك ده مش مدعوم أو مش صحيح.';
  if (c.includes('unsupported') || c.includes('service.unsupported')) return 'المنصة دي مش مدعومة.';
  if (c.includes('private')) return 'البوست خاص، مش متاح للتحميل.';
  if (c.includes('age')) return 'البوست معمّر، محتاج تسجيل دخول.';
  if (c.includes('unavailable') || c.includes('not.found') || c.includes('content.not')) return 'الفيديو مش متاح (يمكن مقفول أو محتاج تسجيل دخول).';
  if (c.includes('too.large')) return 'الملف كبير أوي على السيرفر.';
  return 'السيرفر مردّش. جرّب تاني.';
}

async function resolveCobalt(u, label) {
  let lastErr = null;
  for (const base of CFG.cobalt) {
    try {
      const d = await getJson(base + '/', 35000, {
        method: 'POST',
        headers: { 'Accept': 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: u.toString(),
          videoQuality: '1080',
          filenameStyle: 'basic',
          disableMetadata: false
        })
      });
      if (d.status === 'error') { lastErr = new AppError(cobaltMsg(d.error && d.error.code)); continue; }
      const items = [];
      const add = (url, name, lab, note, kind) => items.push({
        url, filename: safeName(name, 'file.mp4'), label: lab, note: note || '', kind: kind || 'video'
      });
      if (d.status === 'tunnel' || d.status === 'redirect') {
        add(d.url, d.filename, 'الفيديو', d.status === 'tunnel' ? 'بيمر من السيرفر' : 'لينك مباشر');
      } else if (d.status === 'picker' && Array.isArray(d.picker)) {
        d.picker.forEach((p, i) => add(
          p.url,
          'media_' + (i + 1) + '.' + (p.type === 'photo' ? 'jpg' : 'mp4'),
          p.type === 'photo' ? 'صورة ' + (i + 1) : 'فيديو ' + (i + 1),
          '', p.type === 'photo' ? 'image' : 'video'
        ));
        if (d.audio) add(d.audio, d.audioFilename || 'audio.mp3', 'الصوت', 'MP3', 'audio');
      } else if (d.status === 'local-processing' && Array.isArray(d.tunnel) && d.tunnel[0]) {
        add(d.tunnel[0], (d.output && d.output.filename) || 'video.mp4', 'الفيديو', 'بيمر من السيرفر');
      }
      if (!items.length) { lastErr = new AppError('مفيش ملف في اللينك ده.'); continue; }
      return { title: '', author: label || '', thumb: '', items };
    } catch (e) {
      if (e && e.body && e.body.error) lastErr = new AppError(cobaltMsg(e.body.error.code));
      else lastErr = e;
    }
  }
  throw lastErr || new AppError('مش قادر أوصل للسيرفر.');
}

/* ---------- لينك مباشر ---------- */

async function resolveDirect(u) {
  const name = decodeURIComponent((u.pathname.split('/').pop() || 'ملف'));
  let size = 0, type = '';
  try {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), 12000);
    const r = await fetch(u.toString(), { method: 'HEAD', signal: c.signal, credentials: 'omit' });
    clearTimeout(t);
    if (r.ok) {
      size = Number(r.headers.get('content-length') || 0);
      type = r.headers.get('content-type') || '';
    }
  } catch (e) { /* نكمّل من غير معلومات */ }
  if (/text\/html/i.test(type)) throw new AppError('اللينك ده صفحة ويب، مش ملف. حط لينك ملف فيديو أو صورة مباشر.');
  const isImg = /^image\//i.test(type) || /\.(jpe?g|png|gif|webp)$/i.test(u.pathname);
  return {
    title: name,
    author: u.hostname,
    thumb: isImg ? u.toString() : '',
    items: [{
      url: u.toString(),
      filename: safeName(name, isImg ? 'image.jpg' : 'video.mp4'),
      label: isImg ? 'الصورة' : 'الملف',
      note: [fmtSize(size), type.split(';')[0]].filter(Boolean).join(' · '),
      kind: isImg ? 'image' : 'video'
    }]
  };
}

/* ---------- التوجيه ---------- */

async function resolve(raw) {
  const u = normalize(raw);
  if (!u) throw new AppError('اللينك مش صحيح.', 'لازم يبدأ بـ https:// أو يكون اسم موقع زي tiktok.com/…');
  const det = detect(u);
  switch (det.kind) {
    case 'youtube':
      throw new AppError('يوتيوب مش مدعوم هنا.', 'يوتيوب بتطلب تسجيل دخول لأي تحميل من برّه. لو الفيديو بتاعك، نزّله من YouTube Studio.');
    case 'x': return resolveX(det.url);
    case 'tiktok': return resolveTikTok(det.url);
    case 'instagram': return resolveInstagram(det.url);
    case 'direct': return resolveDirect(det.url);
    case 'facebook': return resolveCobalt(det.url, 'فيسبوك');
    case 'reddit': return resolveCobalt(det.url, 'ريديت');
    default: return resolveCobalt(det.url, u.hostname);
  }
}

/* ---------- العرض ---------- */

function clearResult() {
  result.hidden = true;
  result.innerHTML = '';
  result.classList.remove('result');
  void result.offsetWidth;
  result.classList.add('result');
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function render(data) {
  clearResult();
  const token = String(Date.now());
  result.dataset.token = token;
  let thumbBox = null;

  function addThumb(url, fade) {
    if (thumbBox) { thumbBox.remove(); }
    const box = el('div', 'thumb' + (fade ? ' fadein' : ''));
    const ph = el('span', 'ph', 'الصورة');
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.addEventListener('load', () => { img.classList.add('ready'); ph.remove(); });
    img.addEventListener('error', () => { img.remove(); });
    img.src = url;
    box.appendChild(img);
    box.appendChild(ph);
    if (fade) result.insertBefore(box, result.firstChild);
    else result.appendChild(box);
    thumbBox = box;
  }

  if (data.thumb) addThumb(data.thumb, false);

  const meta = el('div', 'meta');
  const titleEl = el('b', null, data.title || 'جاهز للتحميل');
  titleEl.dir = 'auto';
  meta.appendChild(titleEl);
  const sub = el('span', null, data.author || '');
  sub.dir = 'auto';
  if (sub.textContent) meta.appendChild(sub);
  const chips = el('div', 'chips');
  const vids = data.items.filter((i) => i.kind === 'video').length;
  if (vids) chips.appendChild(el('span', 'chip', vids === 1 ? 'فيديو' : vids + ' فيديو'));
  const withSize = data.items.find((i) => /ميجا|كيلو/.test(i.note || ''));
  if (withSize) {
    const c = el('span', 'chip', withSize.note.split(' · ')[0]);
    c.dir = 'auto';
    chips.appendChild(c);
  }
  if (chips.children.length) meta.appendChild(chips);
  result.appendChild(meta);

  const opts = el('div', 'opts');
  data.items.forEach((item, i) => {
    const row = el('div', 'opt');
    row.style.setProperty('--i', i);
    const txt = el('div', 'txt');
    const lb = el('b', null, item.label || 'تحميل');
    lb.dir = 'auto';
    txt.appendChild(lb);
    if (item.note) { const nt = el('small', null, item.note); nt.dir = 'auto'; txt.appendChild(nt); }
    const btn = el('button', 'dl', 'حمّل');
    btn.type = 'button';
    btn.addEventListener('click', () => save(item, btn, row));
    row.appendChild(txt);
    row.appendChild(btn);
    opts.appendChild(row);
  });
  result.appendChild(opts);

  result.hidden = false;
  requestAnimationFrame(() => {
    result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  // تفاصيل إضافية بتيجي بعد كده (عنوان/صورة) من غير ما تعطّل العرض
  if (typeof data.enrich === 'function') {
    data.enrich().then((extra) => {
      if (!extra || result.dataset.token !== token) return;
      if (extra.title && (!data.title || titleEl.textContent === 'جاهز للتحميل')) {
        titleEl.textContent = extra.title;
        titleEl.dir = 'auto';
      }
      if (extra.thumb && !thumbBox) addThumb(extra.thumb, true);
    }).catch(() => {});
  }
}

function renderError(err) {
  clearResult();
  const box = el('div', 'errbox');
  const ic = el('div', 'ic');
  ic.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 8v5"/><circle cx="12" cy="16.6" r=".9" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="9"/></svg>';
  const t = el('div', 't');
  t.appendChild(el('b', null, err.message || 'حصلت مشكلة.'));
  if (err.hintText) t.appendChild(el('p', null, err.hintText));
  box.appendChild(ic);
  box.appendChild(t);
  result.appendChild(box);

  const again = el('button', 'again', 'جرّب لينك تاني');
  again.type = 'button';
  again.addEventListener('click', () => {
    input.focus();
    input.select();
    result.hidden = true;
  });
  result.appendChild(again);

  result.hidden = false;
  setHint('مش قادر أحمّل اللينك ده. جرّب لينك تاني.', 'err');
  requestAnimationFrame(() => result.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
}

/* ---------- التحميل ---------- */

function showBar(row, pct) {
  let bar = $('.bar', row);
  if (!bar) {
    row.classList.add('column');
    bar = el('div', 'bar');
    bar.appendChild(document.createElement('i'));
    row.appendChild(bar);
  }
  bar.firstElementChild.style.width = Math.max(2, Math.min(100, pct)) + '%';
}

function saveBlob(blob, filename) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 5000);
}

async function save(item, btn, row) {
  const old = btn.textContent;
  let done = false;
  btn.disabled = true;
  btn.textContent = 'بيحمّل…';
  setHint('بنحمّل الملف… استنى شوية.', '');
  try {
    const r = await fetch(item.url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!r.ok) throw new Error('http ' + r.status);
    const total = Number(r.headers.get('content-length') || 0);
    const type = r.headers.get('content-type') || (item.kind === 'image' ? 'image/jpeg' : 'video/mp4');
    let blob;
    if (r.body && r.body.getReader) {
      const reader = r.body.getReader();
      const chunks = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        got += value.length;
        showBar(row, total ? (got / total) * 100 : Math.min(96, got / 500000));
        btn.textContent = total ? Math.round((got / total) * 100) + '%' : 'بيحمّل…';
      }
      blob = new Blob(chunks, { type });
    } else {
      blob = await r.blob();
    }
    showBar(row, 100);

    const file = new File([blob], item.filename, { type: blob.type || 'video/mp4' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: item.filename });
        setHint('تم. اختار «حفظ في الصور» أو «حفظ في الملفات».', 'ok');
      } catch (e) {
        if (e && e.name === 'AbortError') setHint('اتلغى الحفظ.', '');
        else { saveBlob(blob, item.filename); setHint('اتحفظ في الملفات ← التنزيلات.', 'ok'); }
      }
    } else {
      saveBlob(blob, item.filename);
      setHint('اتحفظ في الملفات ← التنزيلات.', 'ok');
    }
    btn.textContent = 'تم ✓';
    done = true;
  } catch (e) {
    setHint('مش قادر أسحب الملف مباشرة. فتحته في تاب جديد — دوس زر المشاركة ← حفظ في الملفات.', 'warn');
    window.open(item.url, '_blank', 'noopener');
  } finally {
    btn.disabled = false;
    if (done) {
      btn.textContent = 'تم ✓';
      setTimeout(() => { btn.textContent = old; }, 2600);
    } else {
      btn.textContent = old;
    }
  }
}

/* ---------- الأحداث ---------- */

let running = false;

async function run() {
  if (running) return;
  const raw = input.value.trim();
  if (!raw) {
    setHint('حط اللينك الأول.', 'err');
    input.focus();
    return;
  }
  running = true;
  result.hidden = true;
  busy(true);
  setHint('بنقرا اللينك…', '');
  const t1 = setTimeout(() => setHint('بندوّر على الفيديو…', ''), 900);
  try {
    const data = await resolve(raw);
    clearTimeout(t1);
    setHint('لقيته. دوس «حمّل».', 'ok');
    render(data);
  } catch (e) {
    clearTimeout(t1);
    if (!(e instanceof AppError)) e = new AppError('حصلت مشكلة. جرّب تاني.');
    renderError(e);
  } finally {
    running = false;
    busy(false);
  }
}

goBtn.addEventListener('click', run);
input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
input.addEventListener('input', () => {
  if (hint.classList.contains('err')) setHint('تيك توك، إكس (تويتر)، إنستجرام، وأي لينك ملف مباشر.', '');
});

pasteBtn.addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      input.value = text.trim();
      setHint('جاهز. دوس «هات الفيديو».', '');
      input.focus();
    }
  } catch (e) {
    input.focus();
    setHint('المتصفح مش سامح بالقراءة من الحافظة. الصق بإيدك (ضغطة طويلة ← لصق).', '');
  }
});

/* التقط لينك لو الصفحة اتفتحت من مشاركة */
(function () {
  const p = new URLSearchParams(location.search).get('url');
  if (p) { input.value = p; }
})();
