'use strict';

const DATA_URL = './data.json';

async function load() {
  const r = await fetch(DATA_URL, { cache: 'no-store' });
  return r.json();
}

function escapeHtml(s) {
  if (s == null) return '';
  return String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
}

function renderStats(d) {
  const dt = new Date(d.generated_at);
  const when = dt.toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Moscow' });
  document.getElementById('stats-text').textContent =
    `${d.total_posts} опубликованных постов · средний ERR ${d.overall.mean_err}‰ · медиана ${d.overall.median_err}‰ (пересылок на 1000 просмотров) · обновлено ${when} МСК`;
  document.getElementById('date-range').textContent = `${d.date_range.min} – ${d.date_range.max}`;
}

function renderChannels(rows) {
  const max = Math.max(...rows.map(r => r.mean_err));
  const html = rows.map(r => {
    const pct = (r.mean_err / max * 100).toFixed(0);
    const platCls = r.platform === 'telegram' ? 'tg' : r.platform === 'vk' ? 'vk' : '';
    return `<div class="hbar-row">
      <div class="hbar-label">@${escapeHtml(r.channel)}</div>
      <div class="hbar-track"><div class="hbar-fill ${platCls}" style="width:${pct}%"></div></div>
      <div class="hbar-value">${r.mean_err}‰</div>
      <div class="hbar-meta">n=${r.posts}</div>
    </div>`;
  }).join('');
  document.getElementById('chart-channels').innerHTML = html;
}

function renderVerticalBars(rows, mountId, opts) {
  const o = opts || {};
  const valueKey = o.valueKey || 'mean_err';
  const labelKey = o.labelKey || 'day';
  const max = Math.max(...rows.map(r => r[valueKey]));
  const html = rows.map(r => {
    const h = max > 0 ? Math.max((r[valueKey] / max * 100), 2) : 2;
    const n = r.n != null ? r.n : null;
    const weak = n != null && n < (o.weakThreshold || 3);
    const showValue = !o.hideValue && r[valueKey] > 0;
    return `<div class="vbar" title="${escapeHtml(String(r[labelKey]))}: ${r[valueKey]}${o.suffix||''}${n!=null?` (n=${n})`:''}">
      ${showValue ? `<div class="vbar-value">${r[valueKey]}${o.shortSuffix||''}</div>` : ''}
      <div class="vbar-fill ${weak ? 'weak' : ''}" style="height:${h}%"></div>
      <div class="vbar-label">${escapeHtml(String(r[labelKey]))}</div>
    </div>`;
  }).join('');
  document.getElementById(mountId).innerHTML = html;
}

function renderCompare(rows, mountId, opts) {
  const o = opts || {};
  const labelKey = o.labelKey || 'platform';
  const max = Math.max(...rows.map(r => r.mean_err));
  const html = `<div class="compare-rows">` + rows.map(r => {
    const pct = max > 0 ? (r.mean_err / max * 100).toFixed(0) : 0;
    return `<div class="compare-row">
      <div class="lbl">${escapeHtml(String(r[labelKey]))} <small style="color:#888">(n=${r.posts})</small></div>
      <div class="bar"><div style="width:${pct}%"></div></div>
      <div class="val">${r.mean_err}‰</div>
    </div>`;
  }).join('') + `</div>`;
  document.getElementById(mountId).innerHTML = html;
}

function renderTopForwarded(rows) {
  const html = rows.map(r => `
    <div class="tf-row">
      <div class="tf-date">${escapeHtml(r.date)}</div>
      <div class="tf-source">@${escapeHtml(r.source)}</div>
      <div class="tf-num">${r.forwards}↗</div>
      <div class="tf-num">${r.err}‰</div>
      <div class="tf-text">${escapeHtml(r.text)}…</div>
      <a href="${escapeHtml(r.link)}" target="_blank" rel="noopener" aria-label="Открыть пост">↗</a>
    </div>`).join('');
  document.getElementById('top-forwarded').innerHTML = html;
}

function renderInsights(d) {
  // Channels insight
  const tc = d.top_channels;
  const tgTop = (tc || []).filter(c => c.platform === 'telegram').slice(0, 3);
  if (tgTop.length >= 3) {
    const names = tgTop.map(c => '@' + escapeHtml(c.channel)).join(', ');
    const top3err = tgTop.reduce((s, c) => s + c.mean_err, 0) / tgTop.length;
    const avg = d.overall.mean_err;
    const ratio = (top3err / avg).toFixed(1);
    setInsight('insight-channels',
      `Три лучших Telegram-источника (${names}) дают средний ERR <strong>${top3err.toFixed(1)}‰</strong> — в ${ratio} раза выше среднего по каналу (${avg}‰).`);
  }

  // Day-of-week insight
  const dow = d.by_day_of_week;
  if (dow && dow.length === 7) {
    const sorted = [...dow].sort((a, b) => b.mean_err - a.mean_err);
    const best = sorted[0], worst = sorted[6];
    const ratio = (best.mean_err / worst.mean_err).toFixed(1);
    setInsight('insight-dow',
      `Самый эффективный день — <strong>${best.day} (${best.mean_err}‰)</strong>, наименее эффективный — <strong>${worst.day} (${worst.mean_err}‰)</strong>: разрыв в ${ratio} раза. Это указывает на сезонный паттерн внимания аудитории: рабочие дни школьника отличаются от выходных, и публикация в правильный день поднимает ERR без увеличения объёма контента.`);
  }

  // Hour insight
  const hr = d.by_hour;
  if (hr && hr.length === 24) {
    const valid = hr.filter(h => h.n >= 3);
    const sorted = [...valid].sort((a, b) => b.mean_err - a.mean_err);
    if (sorted.length >= 2) {
      const peak1 = sorted[0], peak2 = sorted[1];
      setInsight('insight-hour',
        `Часы максимальной вовлечённости — <strong>${peak1.hour}:00 (${peak1.mean_err}‰)</strong> и <strong>${peak2.hour}:00 (${peak2.mean_err}‰)</strong>. Они задают окно публикации, в которое имеет смысл выпускать материалы с наибольшим резонансным потенциалом. На этих данных и построен временной слот публикаций 13:00–17:00 МСК в текущей конфигурации системы.`);
    }
  }

  // Platform insight
  const plat = d.by_platform;
  if (plat && plat.length >= 2) {
    const cur = plat.find(p => p.group === 'cur');
    const vk = plat.find(p => p.group === 'vk');
    const none = plat.find(p => p.group === 'none');
    if (cur && vk) {
      const diff = ((cur.mean_err / vk.mean_err - 1) * 100).toFixed(0);
      setInsight('insight-platform',
        `Посты курации из Telegram-источников дают средний ERR на <strong>${diff}%</strong> выше, чем репосты из ВКонтакте (${cur.mean_err}‰ против ${vk.mean_err}‰)${none ? `; посты без распознанного источника — ${none.mean_err}‰` : ''}.`);
    }
  }

  // Text length insight
  const len = d.by_text_length;
  if (len && len.length === 3) {
    const best = [...len].sort((a, b) => b.mean_err - a.mean_err)[0];
    const map = { short: 'короткий', medium: 'средний', long: 'длинный' };
    setInsight('insight-length',
      `Наилучшие показатели у публикаций <strong>${map[best.length] || best.length}</strong> длины (${best.mean_err}‰). Слишком короткие посты не дают подписчику повода реагировать, слишком длинные — превышают порог внимания. Эта закономерность учтена в промпте генерации AI-дайджестов.`);
  }

  // Histogram insight
  const hist = d.err_histogram;
  if (hist && hist.length > 0) {
    const total = hist.reduce((s, h) => s + h.n, 0);
    const tail = hist.slice(-3).reduce((s, h) => s + h.n, 0);
    const tailPct = (tail / total * 100).toFixed(0);
    setInsight('insight-histogram',
      `Около <strong>${tailPct}%</strong> публикаций попадают в правый хвост распределения (ERR ≥ 18‰) — это сравнительно небольшая, но непропорционально влиятельная группа постов, на которой держится бо́льшая часть охвата канала. Задача алгоритма скоринга — увеличить долю таких публикаций в потоке.`);
  }

  // Top forwarded insight
  const fwd = d.top_forwarded;
  if (fwd && fwd.length >= 5) {
    const channels = [...new Set(fwd.map(f => f.source).filter(Boolean))];
    const fwdSum = fwd.reduce((s, f) => s + f.forwards, 0);
    setInsight('insight-forwarded',
      `Наиболее виральные публикации сосредоточены в ${channels.length} источника${channels.length > 1 ? 'х' : ''} (${channels.slice(0, 3).map(c => '@' + escapeHtml(c)).join(', ')}). Восемь топ-постов суммарно дали <strong>${fwdSum}</strong> пересылок — это указывает на воспроизводимость виральности при правильно отобранном контенте, а не на случайные всплески.`);
  }
}

function setInsight(id, html) {
  const el = document.getElementById(id);
  if (el) el.innerHTML = html;
}

function fmtMetric(v, unit) {
  if (v == null) return '—';
  if (unit === '%' || unit === '‰') return v.toFixed ? v.toFixed(1) : String(v);
  if (unit === '/post') return Math.round(v * 10) / 10;
  return v;
}

const GROUP_ORDER = ['cur', 'none', 'vk'];
const GROUP_ROLE = { cur: 'treatment', none: 'none', vk: 'control' };

function renderYoY(yoy, mounts) {
  if (!yoy || !yoy.series || !GROUP_ORDER.every(k => yoy.series[k])) {
    const tl = document.getElementById(mounts.timeline);
    if (tl) tl.textContent = 'нет данных';
    return;
  }
  const unit = yoy.unit || '';
  const metricShort = yoy.metric_label_short || yoy.metric_label || 'метрика';
  const S = yoy.series;
  const by = yoy.baseline_year, cy = yoy.curation_year;

  // Headline: по ячейке на группу
  document.getElementById(mounts.headline).classList.add('yoy-headline-3');
  document.getElementById(mounts.headline).innerHTML = GROUP_ORDER.map(k => {
    const s = S[k];
    const val = s.mean_ratio != null ? `×${s.mean_ratio}` : 'нет базы';
    const sub = s.mean_ratio != null
      ? `${s.pairs.length} пар месяцев, n=${s.pre_n}→${s.cur_n}`
      : `до 12 фев 2026 таких постов было ${s.baseline_n} — сравнивать не с чем`;
    return `<div class="yoy-h-cell yoy-h-cell-${k}">
      <div class="yoy-h-lbl">${escapeHtml(s.label)} · ${by}→${cy}</div>
      <div class="yoy-h-val">${val}</div>
      <div class="yoy-h-sub">${escapeHtml(sub)}</div>
    </div>`;
  }).join('');

  // Timelines
  const tlMount = document.getElementById(mounts.timeline);
  function tlBlock(series, role) {
    const tl = series.timeline;
    if (!tl.length) return '';
    const maxV = Math.max(...tl.map(m => m.mean));
    const firstCurIdx = tl.findIndex(m => m.phase === 'curation');
    const cols = tl.length;
    const markerLeftPct = firstCurIdx > 0 ? (firstCurIdx / cols * 100) : -1;
    const markerHtml = markerLeftPct >= 0
      ? `<div class="yoy-tl-marker" style="left:${markerLeftPct}%;"><div class="yoy-tl-marker-line"></div><div class="yoy-tl-marker-label">старт курации<br><small>12 фев 2026</small></div></div>`
      : '';
    const bars = tl.map(m => {
      const hpct = maxV > 0 ? Math.max((m.mean / maxV * 100), 2) : 2;
      const cls = m.phase === 'curation' ? 'cur' : 'pre';
      return `<div class="yoy-tl-bar ${cls}${m.n < 5 ? ' weak' : ''}" title="${escapeHtml(m.label)}: ${m.mean}${unit === '/post' ? '' : unit} (n=${m.n})">
        <div class="yoy-tl-val">${fmtMetric(m.mean, unit)}</div>
        <div class="yoy-tl-fill" style="height:${hpct}%"></div>
        <div class="yoy-tl-lbl">${escapeHtml(m.label)}</div>
      </div>`;
    }).join('');
    const tail = series.mean_ratio != null ? ` — год к году ×${series.mean_ratio}` : ' — с февраля 2026, базы за прошлый год нет';
    return `<div class="yoy-tl-block yoy-tl-${role}">
      <div class="yoy-tl-title">${escapeHtml(series.label)}${tail}</div>
      <div class="yoy-tl-scroll"><div class="yoy-tl-bars" style="--yoy-cols:${cols};">${bars}${markerHtml}</div></div>
    </div>`;
  }
  const yLabel = unit === '/post' ? `${metricShort} на пост, среднее` : `${metricShort}, среднее за месяц`;
  tlMount.innerHTML = GROUP_ORDER.map(k => tlBlock(S[k], GROUP_ROLE[k])).join('')
    + `<div class="yoy-tl-axis"><span class="yoy-legend"><span class="sw pre"></span>до 12 фев 2026</span><span class="yoy-legend"><span class="sw cur"></span>после 12 фев 2026</span><span class="yoy-axis-y">ось Y — ${yLabel}</span></div>`;

  // Pairs
  function pairsBlock(series, role) {
    const pr = series.pairs;
    if (!pr.length) return '';
    const maxPair = Math.max(...pr.flatMap(p => [p.pre.mean, p.cur.mean]));
    const rows = pr.map(p => {
      const hPre = (p.pre.mean / maxPair * 100).toFixed(1);
      const hCur = (p.cur.mean / maxPair * 100).toFixed(1);
      const arrow = p.delta_pct >= 0 ? '↑' : '↓';
      const dsign = p.delta_pct >= 0 ? '+' : '';
      const dCls  = p.delta_pct >= 0 ? 'up' : 'down';
      return `<div class="yoy-pair">
        <div class="yoy-pair-bars">
          <div class="yoy-bar pre" style="height:${hPre}%" title="${p.year_pre}: ${p.pre.mean} (n=${p.pre.n})">
            <div class="yoy-bar-val">${fmtMetric(p.pre.mean, unit)}</div>
          </div>
          <div class="yoy-bar cur ${role}" style="height:${hCur}%" title="${p.year_cur}: ${p.cur.mean} (n=${p.cur.n})${p.partial ? ' [partial]' : ''}">
            <div class="yoy-bar-val">${fmtMetric(p.cur.mean, unit)}</div>
          </div>
        </div>
        <div class="yoy-pair-label">${escapeHtml(p.label)}${p.partial ? '*' : ''}</div>
        <div class="yoy-pair-delta ${dCls}">
          <span class="ratio">×${p.ratio}</span>
          <span class="pct">${arrow}${dsign}${p.delta_pct}%</span>
        </div>
      </div>`;
    }).join('');
    const footnote = pr.some(p => p.partial) ? `<div class="yoy-pair-footnote">* неполный месяц — ${by}-й обрезан до того же числа</div>` : '';
    return `<div class="yoy-pairs-row yoy-pairs-${role}">
      <div class="yoy-pairs-row-title">${escapeHtml(series.label)} — средний ×${series.mean_ratio}</div>
      <div class="yoy-pairs-grid">${rows}</div>
      ${footnote}
    </div>`;
  }
  document.getElementById(mounts.pairs).innerHTML = GROUP_ORDER.map(k => pairsBlock(S[k], GROUP_ROLE[k])).join('');

  // Insight
  const ratios = k => S[k].pairs.map(p => `${p.label} ×${p.ratio}`).join(' · ');
  const bullets = [
    `<li><strong>Курация: базы за ${by} нет.</strong> До 12 фев 2026 постов с распознанным TG-источником было ${S.cur.baseline_n}, поэтому «год к году» для курации не считается. Её эффект — в карточке «Тот же месяц» выше.</li>`,
    S.none.mean_ratio != null ? `<li><strong>Без источника: ×${S.none.mean_ratio}</strong> (по медианам ×${S.none.median_ratio})<br><small>${ratios('none')}</small></li>` : '',
    S.vk.mean_ratio != null ? `<li><strong>VK-репосты: ×${S.vk.mean_ratio}</strong> (по медианам ×${S.vk.median_ratio})<br><small>${ratios('vk')}</small></li>` : '',
    `<li><strong>Что это значит.</strong> Две группы без курации показывают общий тренд канала год к году. Пары месяцев, где в одной из групп меньше ${yoy.min_pair_n} постов, не учитываются.</li>`,
  ];
  setInsight(mounts.insight, `<ul class="insight-list">${bullets.join('')}</ul>`);
}

function renderSameMonth(sm) {
  const mount = document.getElementById('chart-same-month');
  if (!sm || !sm.err || !sm.err.months.length) { if (mount) mount.textContent = 'нет данных'; return; }
  const e = sm.err, f = sm.forwards || { median_ratio: null, months_cur_better: 0, months_matched: 0 };
  const x = v => v == null ? '—' : `×${v}`;
  document.getElementById('same-month-headline').classList.add('yoy-headline-3');
  document.getElementById('same-month-headline').innerHTML = `
    <div class="yoy-h-cell yoy-h-cell-cur">
      <div class="yoy-h-lbl">ERR: курация лучше остальных</div>
      <div class="yoy-h-val">${e.months_cur_better} из ${e.months_matched}</div>
      <div class="yoy-h-sub">месяцев с февраля 2026</div>
    </div>
    <div class="yoy-h-cell yoy-h-cell-cur">
      <div class="yoy-h-lbl">ERR, медиана по месяцам</div>
      <div class="yoy-h-val">${x(e.median_ratio)}</div>
      <div class="yoy-h-sub">курация к остальным постам</div>
    </div>
    <div class="yoy-h-cell yoy-h-cell-cur">
      <div class="yoy-h-lbl">Пересылки на пост</div>
      <div class="yoy-h-val">${x(f.median_ratio)}</div>
      <div class="yoy-h-sub">лучше в ${f.months_cur_better} из ${f.months_matched} месяцев</div>
    </div>`;
  const maxV = Math.max(...e.months.flatMap(m => [m.cur.median, m.rest.median])) || 1;
  mount.innerHTML = `<div class="sm-grid">` + e.months.map(m => {
    const hc = (m.cur.median / maxV * 100).toFixed(1), hr = (m.rest.median / maxV * 100).toFixed(1);
    const up = m.ratio == null || m.ratio >= 1;
    return `<div class="yoy-pair">
      <div class="yoy-pair-bars">
        <div class="yoy-bar cur treatment" style="height:${hc}%" title="Курация: медиана ${m.cur.median} (n=${m.cur.n})"><div class="yoy-bar-val">${fmtMetric(m.cur.median, '‰')}</div></div>
        <div class="yoy-bar pre" style="height:${hr}%" title="Остальные: медиана ${m.rest.median} (n=${m.rest.n})"><div class="yoy-bar-val">${fmtMetric(m.rest.median, '‰')}</div></div>
      </div>
      <div class="yoy-pair-label">${escapeHtml(m.label)}${m.partial ? '*' : ''}</div>
      <div class="yoy-pair-delta ${up ? 'up' : 'down'}"><span class="ratio">${x(m.ratio)}</span><span class="pct">n ${m.cur.n} / ${m.rest.n}</span></div>
    </div>`;
  }).join('') + `</div>
  <div class="yoy-tl-axis"><span class="yoy-legend"><span class="sw cur"></span>курация (TG-источник)</span><span class="yoy-legend"><span class="sw pre"></span>остальные посты: без источника и VK</span><span class="yoy-axis-y">медиана ERR за месяц, пересылок на 1000 просмотров</span></div>
  ${e.months.some(m => m.partial) ? '<div class="yoy-pair-footnote">* месяц ещё идёт</div>' : ''}`;
  const worse = e.months.filter(m => m.ratio != null && m.ratio < 1).map(m => m.label).join(', ');
  setInsight('insight-same-month', `<ul class="insight-list">
    <li><strong>Почему это сравнение честнее «года к году».</strong> Внутри одного месяца у постов одна аудитория, одно число подписчиков и один сезон ЕГЭ — разница между группами не объясняется общим трендом канала.</li>
    <li><strong>Итог.</strong> Посты курации пересылают в ${e.median_ratio ?? '—'} раза чаще на 1000 просмотров, чем остальные посты того же месяца (медиана по ${e.months_matched} месяцам)${worse ? `; исключение — ${worse}` : ''}.</li>
    <li><strong>Ограничение.</strong> Курация берёт посты, которые уже хорошо зашли в канале-источнике. Карточка показывает, что отбор работает, но не доказывает, что курация растит сам канал. Месяцы, где в группе меньше ${e.min_n} постов, не показаны.</li>
  </ul>`);
}

async function init() {
  const d = await load();
  renderStats(d);
  renderSameMonth(d.same_month);
  renderYoY(d.by_month_yoy, { headline:'yoy-headline', timeline:'chart-yoy-timeline', pairs:'chart-yoy-pairs', insight:'insight-yoy' });
  if (d.by_month_yoy_forwards) renderYoY(d.by_month_yoy_forwards, { headline:'yoy-fwd-headline', timeline:'chart-yoy-fwd-timeline', pairs:'chart-yoy-fwd-pairs', insight:'insight-yoy-fwd' });
  renderChannels(d.top_channels);
  renderVerticalBars(d.by_day_of_week, 'chart-dow', { labelKey: 'day', shortSuffix: '‰' });
  renderVerticalBars(d.by_hour, 'chart-hour', { labelKey: 'hour', shortSuffix: '‰', weakThreshold: 3 });
  renderCompare(d.by_platform, 'chart-platform', { labelKey: 'platform' });
  renderCompare(d.by_text_length, 'chart-length', { labelKey: 'length' });
  renderVerticalBars(d.err_histogram, 'chart-histogram', { labelKey: 'bin', valueKey: 'n', hideValue: false, shortSuffix: '' });
  renderTopForwarded(d.top_forwarded);
  renderInsights(d);
}

init().catch(e => {
  document.getElementById('stats-text').textContent = 'Ошибка загрузки данных: ' + e;
});
