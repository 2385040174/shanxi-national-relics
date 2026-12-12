/* 山西省全国重点文物保护单位分布地图 · 交互逻辑
 * 数据：assets/data.js -> window.SX_GB_DATA（meta + 531 条 items，只读，不增删）
 * 地图：本地 Leaflet 1.9.4 + Leaflet.markercluster，底图 高德
 */
(function () {
  'use strict';

  var DATA = window.SX_GB_DATA;
  if (!DATA || !Array.isArray(DATA.items) || !DATA.items.length) {
    document.getElementById('map').innerHTML =
      '<div style="padding:40px;font-size:14px;color:#9d2c1e;">数据文件 assets/data.js 未正确加载，请确认 assets 目录完整。</div>';
    return;
  }
  var ITEMS = DATA.items;
  var META = DATA.meta || {};
  var TOTAL = ITEMS.length;

  /* ---------- 常量 ---------- */
  var CAT_ORDER = ['古建筑', '古遗址', '古墓葬', '石窟寺及石刻', '近现代重要史迹及代表性建筑', '其他'];
  var CAT_COLOR = {
    '古建筑': '#c2410c',
    '古遗址': '#1d4ed8',
    '古墓葬': '#6d28d9',
    '石窟寺及石刻': '#0e7490',
    '近现代重要史迹及代表性建筑': '#b91c1c',
    '其他': '#57534e'
  };
  var FALLBACK_COLOR = '#57534e';
  var CN_NUM = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  var BATCH_YEAR = META.batchYears || {};

  function colorOf(cat) { return CAT_COLOR[cat] || FALLBACK_COLOR; }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function batchLabel(b) { return '第' + (CN_NUM[b] || b) + '批'; }
  function batchText(item) {
    return batchLabel(item.batch) + ' · ' + item.batchYear + ' 年公布';
  }
  function precisionText(item) {
    return item.precision === 'county'
      ? '县级行政中心参考点（误差约 3–8 公里）'
      : (item.precision || '县级参考点');
  }

  /* ---------- 外链（均为检索入口，非真实图片/视频地址） ---------- */
  var LINKS = [
    { key: 'baike', label: '百度百科' },
    { key: 'video', label: '百度视频' },
    { key: 'map', label: '百度地图' }
  ];
  function linkUrl(key, item) {
    var n = encodeURIComponent(item.name);
    var region = encodeURIComponent(item.name + ' ' + item.city + item.county);
    switch (key) {
      case 'baike': return 'https://baike.baidu.com/item/' + n;
      case 'video': return 'https://www.baidu.com/sf/vsearch?pd=video&tn=vsearch&wd=' + region;
      case 'map': return 'https://map.baidu.com/search/' + region;
      default: return '#';
    }
  }

  /* ---------- 实景图片入口（实时联网检索，非内置图库） ---------- */
  var IMG_NOTE = '图片为实时联网检索，非内置图库';
  var IMG_LINKS = [
    { key: 'baiduImg', label: '百度图片', site: 'image.baidu.com' },
    { key: 'bingImg', label: '必应图片', site: 'bing.com/images' }
  ];
  function imgQuery(item) { return item.name + ' 山西'; }
  function imgUrl(key, item) {
    var q = encodeURIComponent(imgQuery(item));
    switch (key) {
      case 'baiduImg': return 'https://image.baidu.com/search/index?tn=baiduimage&word=' + q;
      case 'bingImg': return 'https://www.bing.com/images/search?q=' + q;
      default: return '#';
    }
  }

  /* ---------- 预计算：分类、批次、城市 ---------- */
  var catCount = {}, batchCount = {}, cityCount = {};
  ITEMS.forEach(function (it) {
    catCount[it.cat] = (catCount[it.cat] || 0) + 1;
    batchCount[it.batch] = (batchCount[it.batch] || 0) + 1;
    cityCount[it.city] = (cityCount[it.city] || 0) + 1;
    it._search = (it.name + ' ' + it.city + ' ' + it.county + ' ' + it.era + ' ' + it.cat + ' ' +
      batchLabel(it.batch) + ' ' + it.batchYear + ' ' + (it.note || '')).toLowerCase();
  });
  var CATS = CAT_ORDER.filter(function (c) { return catCount[c]; })
    .concat(Object.keys(catCount).filter(function (c) { return CAT_ORDER.indexOf(c) < 0; }));
  var BATCHES = Object.keys(batchCount).map(Number).sort(function (a, b) { return a - b; });
  var CITIES = Object.keys(cityCount).sort(function (a, b) { return cityCount[b] - cityCount[a]; });

  /* ---------- 地图初始化 ---------- */
  var map = L.map('map', {
    center: [37.45, 112.45],
    zoom: 7,
    minZoom: 5,
    maxZoom: 18,
    zoomControl: false,
    attributionControl: true,
    preferCanvas: true,
    zoomSnap: 0.5,
    wheelPxPerZoomLevel: 110
  });

  // 高德路网瓦片（国内可直连），GCJ-02 底图与 WGS-84 参考点存在数百米级偏差，远小于坐标本身 3–8 公里精度
  var amapVec = L.tileLayer(
    'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}',
    { subdomains: ['1', '2', '3', '4'], maxZoom: 18, minZoom: 5, attribution: '底图 &copy; 高德地图' }
  ).addTo(map);

  var amapSat = L.tileLayer(
    'https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}',
    { subdomains: ['1', '2', '3', '4'], maxZoom: 18, minZoom: 5, attribution: '影像 &copy; 高德地图' }
  );

  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.control.layers({ '高德路网': amapVec, '高德影像': amapSat }, null, { position: 'topright', collapsed: true }).addTo(map);
  L.control.scale({ position: 'bottomright', imperial: false, maxWidth: 130 }).addTo(map);

  /* ---------- 图标与聚合 ---------- */
  function clusterIcon(cluster) {
    var n = cluster.getChildCount();
    var cls = n >= 150 ? 'big' : (n >= 50 ? 'mid' : '');
    var size = n >= 1000 ? 58 : (n >= 150 ? 52 : (n >= 50 ? 46 : (n >= 10 ? 40 : 34)));
    return L.divIcon({
      html: '<div class="sx-cluster ' + cls + '" style="width:' + size + 'px;height:' + size + 'px;font-size:' +
        (n >= 1000 ? 12 : 12) + 'px">' + n + '</div>',
      className: 'sx-cluster-wrap',
      iconSize: L.point(size, size),
      iconAnchor: L.point(size / 2, size / 2)
    });
  }

  var clusterGroup = L.markerClusterGroup({
    chunkedLoading: true,
    chunkInterval: 120,
    chunkDelay: 30,
    showCoverageOnHover: false,
    zoomToBoundsOnClick: true,
    spiderfyOnMaxZoom: true,
    removeOutsideVisibleBounds: true,
    maxClusterRadius: 55,
    disableClusteringAtZoom: 15,
    iconCreateFunction: clusterIcon
  }).addTo(map);

  var markerById = Object.create(null);

  function buildMarker(item) {
    var c = colorOf(item.cat);
    var icon = L.divIcon({
      className: 'sx-marker-wrap',
      html: '<div class="sx-marker" style="--c:' + c + '"></div>',
      iconSize: L.point(13, 13),
      iconAnchor: L.point(6.5, 6.5)
    });
    var m = L.marker([item.lat, item.lng], {
      icon: icon,
      title: item.name,
      riseOnHover: true,
      keyboard: false,
      bubblingMouseEvents: false
    });
    m.on('mouseover', function (e) { showHover(item, e.originalEvent); });
    m.on('mousemove', function (e) { moveHover(e.originalEvent); });
    m.on('mouseout', scheduleHide);
    m.on('click', function () { openDetail(item); });
    item._marker = m;
    markerById[item.id] = m;
    return m;
  }

  /* ---------- 悬停信息卡 ---------- */
  var hoverEl = document.getElementById('hoverCard');
  var hideTimer = null, hoverItem = null;

  function cardHtml(item) {
    if (item._cardHtml) return item._cardHtml;
    var c = colorOf(item.cat);
    var glyph = item.name.length <= 2 ? item.name : item.name.slice(0, 2);
    var baiduImg = imgUrl('baiduImg', item);
    var links = LINKS.map(function (l) {
      return '<a href="' + linkUrl(l.key, item) + '" target="_blank" rel="noopener noreferrer">' +
        esc(l.label) + '</a>';
    }).join('');
    var imgBtns = IMG_LINKS.map(function (l) {
      return '<a href="' + imgUrl(l.key, item) + '" target="_blank" rel="noopener noreferrer"' +
        ' title="在新标签页打开「' + esc(imgQuery(item)) + '」的' + esc(l.label) + '检索结果">' +
        esc(l.label) + ' ↗</a>';
    }).join('');
    var html =
      '<div class="hc-name">' + esc(item.name) + '</div>' +
      '<div class="hc-tags">' +
        '<span class="tag" style="background:' + c + '1a;color:' + c + ';border-color:' + c + '4d">' + esc(item.cat) + '</span>' +
        '<span class="tag">' + esc(batchLabel(item.batch)) + ' · ' + esc(item.batchYear) + ' 年</span>' +
      '</div>' +
      '<div class="hc-meta">' +
        '<div><span class="k">年代</span>' + esc(item.era || '—') + '</div>' +
        '<div><span class="k">所在地</span>' + esc(item.city) + ' ' + esc(item.county) + '</div>' +
        '<div><span class="k">坐标</span>' + item.lng.toFixed(4) + ', ' + item.lat.toFixed(4) + '</div>' +
        '<div class="hc-prec">坐标精度：' + esc(precisionText(item)) + '，非精确点位</div>' +
      '</div>' +
      '<div class="hc-img">' +
        '<a class="hc-thumb" href="' + baiduImg + '" target="_blank" rel="noopener noreferrer"' +
          ' style="background:linear-gradient(135deg,' + c + ' 0%,' + c + 'b3 100%)"' +
          ' title="在新标签页查看该文物的百度图片检索结果">' + esc(glyph) + '</a>' +
        '<div class="hc-img-main">' +
          '<a class="hc-img-title" href="' + baiduImg + '" target="_blank" rel="noopener noreferrer"' +
            ' title="在新标签页查看该文物的百度图片检索结果">实景图片 ↗</a>' +
          '<div class="hc-img-sub">' + IMG_NOTE + '</div>' +
          '<div class="hc-img-btns">' + imgBtns + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="hc-links">' + links + '</div>' +
      '<div class="hc-hint">点击点位查看完整详情 · 图片经百度 / 必应实时检索，链接内容由第三方站点提供</div>';
    item._cardHtml = html;
    return html;
  }

  function placeHover(x, y) {
    var w = 290, h = hoverEl.offsetHeight || 200;
    var vw = window.innerWidth, vh = window.innerHeight;
    var left = x + 18;
    if (left + w > vw - 12) left = x - w - 18;
    if (left < 12) left = 12;
    var top = y + 16;
    if (top + h > vh - 12) top = Math.max(12, y - h - 16);
    hoverEl.style.left = left + 'px';
    hoverEl.style.top = top + 'px';
  }

  function showHover(item, ev) {
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    if (hoverItem !== item) {
      hoverItem = item;
      hoverEl.innerHTML = cardHtml(item);
    }
    var e = ev || {};
    placeHover(e.clientX || window.innerWidth / 2, e.clientY || 200);
    hoverEl.classList.add('on');
    hoverEl.setAttribute('aria-hidden', 'false');
  }

  function moveHover(ev) {
    if (!ev || !hoverEl.classList.contains('on')) return;
    placeHover(ev.clientX, ev.clientY);
  }

  function hideHoverNow() {
    hoverEl.classList.remove('on');
    hoverEl.setAttribute('aria-hidden', 'true');
  }
  function scheduleHide() {
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(function () { hideHoverNow(); hoverItem = null; }, 220);
  }

  hoverEl.addEventListener('mouseenter', function () {
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
  });
  hoverEl.addEventListener('mouseleave', scheduleHide);

  /* ---------- 详情侧栏 ---------- */
  var detailEl = document.getElementById('detail');
  var dName = document.getElementById('dName');
  var dId = document.getElementById('dId');
  var dBody = document.getElementById('dBody');

  function openDetail(item) {
    hideHoverNow();
    var c = colorOf(item.cat);
    dName.textContent = item.name;
    dId.textContent = '编号 ' + String(item.id).padStart(3, '0') + ' / ' + TOTAL + ' · ' + item.city + item.county;

    var glyph = item.name.length <= 2 ? item.name : item.name.slice(0, 2);
    var baiduImg = imgUrl('baiduImg', item);
    var linksHtml = LINKS.map(function (l) {
      return '<a href="' + linkUrl(l.key, item) + '" target="_blank" rel="noopener noreferrer">' +
        '<span>' + esc(l.label) + '检索「' + esc(item.name) + '」</span><span class="arrow">↗</span></a>';
    }).join('');
    var imgBtnsHtml = IMG_LINKS.map(function (l) {
      return '<a class="img-btn" href="' + imgUrl(l.key, item) + '" target="_blank" rel="noopener noreferrer"' +
        ' title="在新标签页打开「' + esc(imgQuery(item)) + '」的' + esc(l.label) + '检索结果">' +
        '<span class="ib-left"><b>' + esc(l.label) + '</b><i>' + esc(l.site) + '</i></span>' +
        '<span class="arrow">↗</span></a>';
    }).join('');

    dBody.innerHTML =
      '<a class="d-visual" href="' + baiduImg + '" target="_blank" rel="noopener noreferrer"' +
        ' title="点击在新标签页查看「' + esc(imgQuery(item)) + '」的百度图片检索结果"' +
        ' style="background:linear-gradient(135deg,' + c + ' 0%,' + c + 'cc 55%,' + c + '99 100%);">' +
        '<div class="glyph">' + esc(glyph) + '</div>' +
        '<div class="vlabel">' + esc(item.cat).toUpperCase() + '</div>' +
        '<div class="vhit">点击查看实景图片 ↗</div>' +
        '<div class="vnote">占位视觉 · ' + IMG_NOTE + '</div>' +
      '</a>' +
      '<div class="d-tags">' +
        '<span class="tag" style="background:' + c + '1a;color:' + c + ';border-color:' + c + '4d">' + esc(item.cat) + '</span>' +
        '<span class="tag">' + esc(batchLabel(item.batch)) + '</span>' +
        '<span class="tag">' + esc(String(item.batchYear)) + ' 年公布</span>' +
        (item.note ? '<span class="tag">' + esc(item.note) + '</span>' : '') +
      '</div>' +
      '<div class="kv">' +
        '<div class="kv-row"><div class="k">文物名称</div><div class="v">' + esc(item.name) + '</div></div>' +
        '<div class="kv-row"><div class="k">类别</div><div class="v">' + esc(item.cat) + '</div></div>' +
        '<div class="kv-row"><div class="k">批次</div><div class="v">' + esc(batchLabel(item.batch)) + '全国重点文物保护单位（' + esc(String(item.batchYear)) + ' 年公布）</div></div>' +
        '<div class="kv-row"><div class="k">年代</div><div class="v">' + esc(item.era || '—') + '</div></div>' +
        '<div class="kv-row"><div class="k">地级市</div><div class="v">' + esc(item.city) + '</div></div>' +
        '<div class="kv-row"><div class="k">县 / 区</div><div class="v">' + esc(item.county) + '</div></div>' +
        '<div class="kv-row"><div class="k">参考坐标</div><div class="v">' + item.lng.toFixed(5) + ', ' + item.lat.toFixed(5) + '</div></div>' +
        '<div class="kv-row"><div class="k">坐标精度</div><div class="v">' + esc(precisionText(item)) + '</div></div>' +
      '</div>' +
      '<div class="d-sec">实景图片<span>' + IMG_NOTE + '</span></div>' +
      '<div class="d-links d-links-img">' + imgBtnsHtml + '</div>' +
      '<div class="d-sec">延伸检索</div>' +
      '<div class="d-links">' + linksHtml + '</div>' +
      '<div class="d-foot"><b>说明：</b>点位坐标为所属县级行政区中心参考点，用于呈现县域分布格局，误差约 3–8 公里，不代表文物精确位置；精确位置请通过「百度地图」外链核实。<br>' +
        '<b>图片说明：</b>本页不内置任何实景图片或视频文件，上方「百度图片 / 必应图片」为按「文物名称 + 山西」实时联网检索的入口，检索结果与图片版权由第三方站点提供。<br><b>名录来源：</b>' +
        esc(META.source || '山西省文物局官方名录') + '</div>';

    detailEl.classList.add('on');
    detailEl.setAttribute('aria-hidden', 'false');
    dBody.scrollTop = 0;

    if (item._marker) {
      var p = item._marker.getLatLng();
      var b = map.getBounds().pad(-0.18);
      if (!b.contains(p)) map.panTo(p, { animate: true, duration: 0.35 });
    }
  }

  function closeDetail() {
    detailEl.classList.remove('on');
    detailEl.setAttribute('aria-hidden', 'true');
  }
  document.getElementById('dClose').addEventListener('click', closeDetail);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closeDetail(); hideHoverNow(); }
  });
  detailEl.addEventListener('click', function (e) { e.stopPropagation(); });

  /* ---------- 筛选与统计 ---------- */
  var state = { q: '', city: '', cat: '', batch: '' };
  var qEl = document.getElementById('q');
  var cityEl = document.getElementById('city');
  var catEl = document.getElementById('cat');
  var batchEl = document.getElementById('batch');
  var emptyHint = document.getElementById('emptyHint');

  // 下拉选项
  CITIES.forEach(function (c) {
    var o = document.createElement('option');
    o.value = c; o.textContent = c + '（' + cityCount[c] + '）';
    cityEl.appendChild(o);
  });
  CATS.forEach(function (c) {
    var o = document.createElement('option');
    o.value = c; o.textContent = c + '（' + catCount[c] + '）';
    catEl.appendChild(o);
  });
  BATCHES.forEach(function (b) {
    var o = document.createElement('option');
    o.value = String(b); o.textContent = batchLabel(b) + '（' + (BATCH_YEAR[b] || '') + ' 年，' + batchCount[b] + '）';
    batchEl.appendChild(o);
  });

  // 图例
  var legendEl = document.getElementById('legend');
  legendEl.innerHTML = CATS.map(function (c) {
    return '<div class="legend-item" data-cat="' + esc(c) + '"><span class="dot" style="background:' + colorOf(c) + '"></span>' +
      esc(c) + '<span style="color:#b3b7bd">' + catCount[c] + '</span></div>';
  }).join('');
  legendEl.addEventListener('click', function (e) {
    var t = e.target.closest('.legend-item');
    if (!t) return;
    var c = t.getAttribute('data-cat');
    catEl.value = (state.cat === c) ? '' : c;
    state.cat = catEl.value;
    apply();
  });

  var catStatsEl = document.getElementById('catStats');
  var batchStatsEl = document.getElementById('batchStats');

  function renderBars(el, rows, total) {
    if (!rows.length) { el.innerHTML = '<div style="font-size:12px;color:#8a8f98;padding:6px 0;">无匹配数据</div>'; return; }
    var max = 0;
    rows.forEach(function (r) { if (r.n > max) max = r.n; });
    el.innerHTML = rows.map(function (r) {
      var pct = max ? (r.n / max * 100) : 0;
      var share = total ? (r.n / total * 100) : 0;
      return '<div class="bar-row" data-' + (r.type || 'x') + '="' + esc(r.key) + '" title="' + esc(r.label) + '：' + r.n + ' 处（' + share.toFixed(1) + '%）">' +
        '<div class="bar-top"><span class="bar-label">' + esc(r.label) + '</span>' +
        '<span class="bar-val">' + r.n + ' 处</span></div>' +
        '<div class="bar-track"><div class="bar-fill" style="width:' + pct.toFixed(1) + '%;background:' + r.color + '"></div></div>' +
      '</div>';
    }).join('');
  }

  function statsOf(list) {
    var c = {}, b = {};
    list.forEach(function (it) {
      c[it.cat] = (c[it.cat] || 0) + 1;
      b[it.batch] = (b[it.batch] || 0) + 1;
    });
    return { cat: c, batch: b };
  }

  var statTotal = document.getElementById('statTotal');
  var statShown = document.getElementById('statShown');
  var filterState = document.getElementById('filterState');
  var fitBtn = document.getElementById('fitBtn');
  var lastFiltered = ITEMS;

  statTotal.textContent = TOTAL;
  var srcEl = document.getElementById('srcName');
  if (srcEl && META.source) srcEl.textContent = META.source;

  function apply() {
    var q = state.q.trim().toLowerCase();
    var list = [];
    for (var i = 0; i < ITEMS.length; i++) {
      var it = ITEMS[i];
      if (state.city && it.city !== state.city) continue;
      if (state.cat && it.cat !== state.cat) continue;
      if (state.batch && String(it.batch) !== state.batch) continue;
      if (q && it._search.indexOf(q) < 0) continue;
      list.push(it);
    }
    lastFiltered = list;

    // 点位：仅重建筛选后的集合
    clusterGroup.clearLayers();
    var markers = new Array(list.length);
    for (var j = 0; j < list.length; j++) {
      markers[j] = list[j]._marker || buildMarker(list[j]);
    }
    if (markers.length) clusterGroup.addLayers(markers);

    statShown.textContent = list.length;
    emptyHint.style.display = list.length ? 'none' : 'block';

    var s = statsOf(list);
    var catRows = CATS.filter(function (c) { return s.cat[c]; }).map(function (c) {
      return { key: c, label: c, n: s.cat[c], color: colorOf(c), type: 'cat' };
    }).sort(function (a, b) { return b.n - a.n; });
    renderBars(catStatsEl, catRows, list.length);

    var batchRows = BATCHES.filter(function (b) { return s.batch[b]; }).map(function (b) {
      return { key: String(b), label: batchLabel(b) + '（' + (BATCH_YEAR[b] || '') + '）', n: s.batch[b], color: '#9d2c1e', type: 'batch' };
    });
    renderBars(batchStatsEl, batchRows, list.length);

    var active = [];
    if (q) active.push('关键词');
    if (state.city) active.push(state.city);
    if (state.cat) active.push(state.cat);
    if (state.batch) active.push(batchLabel(Number(state.batch)));
    filterState.textContent = active.length ? active.join(' / ') : '全量数据';
  }

  // 统计条点击联动筛选
  catStatsEl.addEventListener('click', function (e) {
    var row = e.target.closest('.bar-row');
    if (!row) return;
    var v = row.getAttribute('data-cat');
    catEl.value = (state.cat === v) ? '' : v;
    state.cat = catEl.value;
    apply();
  });
  batchStatsEl.addEventListener('click', function (e) {
    var row = e.target.closest('.bar-row');
    if (!row) return;
    var v = row.getAttribute('data-batch');
    batchEl.value = (state.batch === v) ? '' : v;
    state.batch = batchEl.value;
    apply();
  });

  var qTimer = null;
  qEl.addEventListener('input', function () {
    if (qTimer) clearTimeout(qTimer);
    qTimer = setTimeout(function () { state.q = qEl.value; apply(); }, 140);
  });
  cityEl.addEventListener('change', function () { state.city = cityEl.value; apply(); });
  catEl.addEventListener('change', function () { state.cat = catEl.value; apply(); });
  batchEl.addEventListener('change', function () { state.batch = batchEl.value; apply(); });

  document.getElementById('resetBtn').addEventListener('click', function () {
    state = { q: '', city: '', cat: '', batch: '' };
    qEl.value = ''; cityEl.value = ''; catEl.value = ''; batchEl.value = '';
    apply();
    map.setView([37.45, 112.45], 7, { animate: true });
    closeDetail();
  });

  fitBtn.addEventListener('click', function () {
    if (!lastFiltered.length) return;
    if (lastFiltered.length === 1) {
      map.setView([lastFiltered[0].lat, lastFiltered[0].lng], 11, { animate: true });
      return;
    }
    var b = L.latLngBounds(lastFiltered.map(function (it) { return [it.lat, it.lng]; }));
    map.fitBounds(b, { padding: [46, 46], animate: true });
  });

  // 点击地图空白关闭详情
  map.on('click', function () { closeDetail(); hideHoverNow(); });

  // 首次渲染
  apply();

  // 调试/自动化句柄（只读引用，不改变业务逻辑）
  window.SX_GB_APP = {
    map: map,
    items: ITEMS,
    openDetail: openDetail,
    showHover: showHover,
    applyFilters: function (patch) {
      if (patch) for (var k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) state[k] = String(patch[k]);
      if (qEl.value !== state.q) qEl.value = state.q;
      cityEl.value = state.city; catEl.value = state.cat; batchEl.value = state.batch;
      apply();
      return lastFiltered.length;
    }
  };

  setTimeout(function () { map.invalidateSize(); }, 60);
  window.addEventListener('resize', function () { map.invalidateSize(); });
})();
