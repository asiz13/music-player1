/* Multi-source playlist import (side bar dialog): NetEase, QQ, Kuwo, JOOX, MusicFree. */

const PROVIDER_IMPORT_META = {
  netease: {
    label: '网易云',
    title: '导入网易云歌单',
    desc: '粘贴网易云歌单分享链接或歌单 ID；输入关键词可搜索公开歌单。',
    inputLabel: '歌单链接或 ID',
    placeholder: 'https://music.163.com/playlist?id=... 或 123456789',
    hint: '支持分享链接、纯数字歌单 ID，或输入关键词搜索歌单',
    searchLabel: '搜索歌单'
  },
  qq: {
    label: 'QQ 音乐',
    title: '导入QQ 音乐歌单',
    desc: '粘贴 QQ 音乐歌单分享链接或歌单 ID；输入关键词可搜索公开歌单。',
    inputLabel: '歌单链接或 ID',
    placeholder: 'https://y.qq.com/n/ryqq/playlist/... 或 123456789',
    hint: '支持分享链接、纯数字歌单 ID，或输入关键词搜索歌单',
    searchLabel: '搜索歌单'
  },
  kuwo: {
    label: '酷我',
    title: '导入酷我歌单',
    desc: '粘贴酷我歌单分享链接或歌单 ID；输入关键词可搜索公开歌单。',
    inputLabel: '歌单链接或 ID',
    placeholder: 'https://www.kuwo.cn/playlist_detail/... 或 123456789',
    hint: '支持分享链接、纯数字歌单 ID，或输入关键词搜索歌单',
    searchLabel: '搜索歌单'
  },
  joox: {
    label: 'JOOX',
    title: '导入JOOX 歌单',
    desc: '粘贴 JOOX 歌单链接或 ID；也可以输入关键词搜索 JOOX 歌曲并导入为歌单。',
    inputLabel: '歌单链接 / ID / 搜索关键词',
    placeholder: 'https://www.joox.com/... 或关键词',
    hint: '支持 JOOX 歌单链接 / ID，或输入关键词搜索歌曲导入',
    searchLabel: '搜索歌曲导入'
  },
  musicfree: {
    label: 'MusicFree',
    title: '从 MusicFree 音源导入歌单',
    desc: '选择已导入 MusicFree 音源提供的榜单 / 歌单。',
    inputLabel: '歌单链接或 ID',
    placeholder: 'https://...',
    hint: '请选择一个榜单后导入',
    searchLabel: ''
  }
};

let providerImportDrafts = {};
let providerImportSearchResults = [];
let providerImportLastKeyword = '';
let providerImportMusicFreeEntries = [];
let providerImportMusicFreeSelected = -1;
let providerImportMusicFreeLoading = false;
let providerImportBusy = false;
let providerImportSequence = 0;

function normalizeProviderImportProvider(provider) {
  if (provider === 'netease' || provider === 'qq' || provider === 'kuwo' ||
    provider === 'joox' || provider === 'musicfree') {
    return provider;
  }
  return 'netease';
}

function playlistProviderLabel(provider) {
  return PROVIDER_IMPORT_META[normalizeProviderImportProvider(provider)].label;
}

function providerImportIsOpen() {
  return Boolean($('playlist-import-modal')?.classList.contains('show'));
}

function providerImportTabs() {
  return Array.from(document.querySelectorAll('#playlist-import-providers [data-import-provider]'));
}

function updateProviderImportTabs(provider) {
  providerImportTabs().forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.importProvider === provider));
  });
}

function setPlaylistImportBusy(busy) {
  providerImportBusy = Boolean(busy);
  const input = $('playlist-import-input');
  const confirm = $('playlist-import-confirm');
  const search = $('playlist-import-search');
  const confirmLabel = $('playlist-import-confirm-label');
  const provider = normalizeProviderImportProvider(pendingPlaylistImportProvider || 'netease');
  if (input) input.disabled = providerImportBusy;
  if (confirm) confirm.disabled = providerImportBusy;
  if (search) search.disabled = providerImportBusy;
  providerImportTabs().forEach(button => { button.disabled = providerImportBusy; });
  document.querySelectorAll('#playlist-import-musicfree select, #playlist-import-musicfree button')
    .forEach(control => { control.disabled = providerImportBusy; });
  document.querySelectorAll('#playlist-import-results .playlist-import-result')
    .forEach(button => { button.disabled = providerImportBusy; });
  if (confirmLabel) {
    confirmLabel.textContent = providerImportBusy
      ? (provider === 'musicfree' ? '正在导入…' : '正在读取…')
      : (provider === 'musicfree' ? '导入所选榜单' : '导入歌单');
  }
}

function providerImportInputWrap() {
  const input = $('playlist-import-input');
  return input ? input.closest('label') : null;
}

function providerImportClearResults() {
  providerImportSearchResults = [];
  providerImportLastKeyword = '';
  const wrap = $('playlist-import-results');
  if (wrap) {
    wrap.replaceChildren();
    wrap.hidden = true;
  }
}

function updateProviderImportActions() {
  const provider = normalizeProviderImportProvider(pendingPlaylistImportProvider || 'netease');
  const search = $('playlist-import-search');
  const confirm = $('playlist-import-confirm');
  const confirmLabel = $('playlist-import-confirm-label');
  if (search) {
    search.hidden = provider === 'musicfree';
    search.textContent = PROVIDER_IMPORT_META[provider].searchLabel || '搜索歌单';
  }
  if (confirm) {
    confirm.hidden = false;
    confirm.disabled = provider === 'musicfree' ? true : providerImportBusy;
  }
  if (confirmLabel && !providerImportBusy) {
    confirmLabel.textContent = provider === 'musicfree' ? '导入所选榜单' : '导入歌单';
  }
}

function providerImportSetMusicFreePanelVisible(visible) {
  const panel = $('playlist-import-musicfree');
  const wrap = providerImportInputWrap();
  if (panel) panel.hidden = !visible;
  if (wrap) wrap.style.display = visible ? 'none' : '';
}

function providerImportEnsureMusicFreePanel() {
  const panel = $('playlist-import-musicfree');
  if (!panel) return null;
  let select = $('playlist-import-musicfree-select');
  let hint = $('playlist-import-musicfree-hint');
  let refresh = $('playlist-import-musicfree-refresh');
  if (!select) {
    select = document.createElement('select');
    select.id = 'playlist-import-musicfree-select';
    select.setAttribute('aria-label', '选择 MusicFree 榜单');
    select.addEventListener('change', () => {
      const index = Number(select.value);
      providerImportMusicFreeSelected = Number.isInteger(index) ? index : -1;
      const entry = providerImportMusicFreeEntries[providerImportMusicFreeSelected];
      if (hint) {
        hint.textContent = entry
          ? `${entry.pluginName} · ${entry.list.title}`
          : '请选择一个榜单后导入';
      }
      const confirm = $('playlist-import-confirm');
      if (confirm) confirm.disabled = providerImportBusy || !entry;
    });
    panel.appendChild(select);
    hint = document.createElement('p');
    hint.id = 'playlist-import-musicfree-hint';
    hint.className = 'playlist-import-hint';
    hint.textContent = '';
    panel.appendChild(hint);
    refresh = document.createElement('button');
    refresh.id = 'playlist-import-musicfree-refresh';
    refresh.type = 'button';
    refresh.className = 'settings-action';
    refresh.textContent = '刷新榜单';
    refresh.addEventListener('click', () => { void loadProviderImportMusicFreeLists(true); });
    panel.appendChild(refresh);
  }
  return { select, hint, refresh };
}

function providerImportSetStatusSafe(message, state = 'idle') {
  if (typeof setPlaylistImportStatus === 'function') {
    setPlaylistImportStatus(message, state);
  }
}

function renderProviderImportProvider(provider, options = {}) {
  provider = normalizeProviderImportProvider(provider);
  pendingPlaylistImportProvider = provider;
  const meta = PROVIDER_IMPORT_META[provider];
  const title = $('playlist-import-title');
  const desc = $('playlist-import-desc');
  const label = $('playlist-import-input-label');
  const input = $('playlist-import-input');
  if (title) title.textContent = meta.title;
  if (desc) desc.textContent = meta.desc;
  if (label) label.textContent = meta.inputLabel;
  if (input) {
    input.placeholder = meta.placeholder;
    if (!options.keepDraft) input.value = providerImportDrafts[provider] || '';
    input.inputMode = provider === 'joox' ? 'search' : 'url';
  }
  updateProviderImportTabs(provider);
  providerImportSetMusicFreePanelVisible(provider === 'musicfree');
  updateProviderImportActions();
  if (provider !== 'musicfree') {
    providerImportSetStatusSafe(meta.hint, 'idle');
    providerImportClearResults();
    if (!options.keepResults) {
      // Results are always cleared on a provider change.
    }
    if (!options.keepFocus) {
      requestAnimationFrame(() => $('playlist-import-input')?.focus());
    }
  } else {
    providerImportSetStatusSafe(meta.hint, 'idle');
    providerImportClearResults();
    void loadProviderImportMusicFreeLists(false);
  }
}

function openProviderPlaylistImport(provider) {
  provider = normalizeProviderImportProvider(provider);
  providerImportDrafts = {};
  providerImportClearResults();
  const modal = $('playlist-import-modal');
  if (!modal) return;
  setPlaylistImportBusy(false);
  modal.classList.add('show');
  renderProviderImportProvider(provider);
  const input = $('playlist-import-input');
  if (provider !== 'musicfree') {
    requestAnimationFrame(() => input?.focus());
  }
}

function switchPlaylistImportProvider(provider) {
  provider = normalizeProviderImportProvider(provider);
  if (providerImportBusy) return;
  const current = normalizeProviderImportProvider(pendingPlaylistImportProvider || 'netease');
  if (provider === current) return;
  const input = $('playlist-import-input');
  if (input) providerImportDrafts[current] = input.value;
  renderProviderImportProvider(provider);
}

function closeProviderPlaylistImport() {
  const modal = $('playlist-import-modal');
  if (!modal) return;
  modal.classList.remove('show');
  setPlaylistImportBusy(false);
  providerImportClearResults();
  const results = $('playlist-import-results');
  if (results) results.hidden = true;
}

function extractProviderPlaylistId(provider, input) {
  const value = String(input || '').trim();
  if (!value) return '';
  const allowAlpha = provider === 'joox';
  try {
    const url = new URL(value);
    const queryId = url.searchParams.get('id') || url.searchParams.get('pid') ||
      url.searchParams.get('disstid') || url.searchParams.get('playlistId') ||
      url.searchParams.get('playlist_id') || url.searchParams.get('listid') ||
      url.searchParams.get('songlistId');
    if (queryId && (/^\d{2,}$/.test(queryId) || (allowAlpha && /^[A-Za-z0-9_-]{3,}$/.test(queryId)))) {
      return queryId;
    }
    const hashMatch = value.match(/[?&#](?:id|pid|disstid|playlistId|playlist_id)=([A-Za-z0-9_-]+)/i);
    if (hashMatch && (allowAlpha || /\d/.test(hashMatch[1]))) return hashMatch[1];
    const pathPatterns = [
      /(?:playlist|playlist_detail|songlist|detail|playlistId)\/([A-Za-z0-9_-]+)/i,
      /\/playlist\/([A-Za-z0-9_-]+)/i
    ];
    for (const pattern of pathPatterns) {
      const match = url.pathname.match(pattern);
      if (match && (allowAlpha || /\d/.test(match[1]))) return match[1];
    }
  } catch (error) {}
  if (/^\d{3,}$/.test(value)) return value;
  if (allowAlpha && /^[A-Za-z0-9_-]{6,}$/.test(value)) return value;
  const digits = value.match(/\d{4,}/);
  return digits ? digits[0] : '';
}

function looksLikeProviderImportKeyword(provider, input) {
  const value = String(input || '').trim();
  if (!value) return false;
  if (/^https?:\/\//i.test(value)) return false;
  if (extractProviderPlaylistId(provider, value)) return false;
  if (/[\u3400-\u9fff]/.test(value) || /\s/.test(value)) return true;
  return /^[A-Za-z0-9]{2,}$/.test(value);
}

function parseProviderImportJson(value) {
  if (value && typeof value === 'object') return value;
  let text = String(value || '').trim();
  if (!text) return null;
  try { return JSON.parse(text); } catch (error) {}
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(text.slice(start, end + 1)); } catch (error) {}
  }
  return null;
}

function providerImportPlainText(value) {
  return String(value || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function providerImportArtist(value) {
  if (Array.isArray(value)) {
    return value.map(item => {
      if (typeof item === 'string') return item;
      return item?.name || item?.title || '';
    }).filter(Boolean).join(' / ');
  }
  if (value && typeof value === 'object') return value.name || value.title || '';
  return String(value || '').trim();
}

function providerImportCover(value) {
  if (!value) return null;
  if (typeof value === 'object') {
    return value.url || value.pic || value.cover || value.img || value.albumArt || null;
  }
  const text = String(value).trim();
  if (!text) return null;
  if (/^https?:/i.test(text)) return text;
  if (text.startsWith('//')) return `https:${text}`;
  return null;
}

function providerImportKuwoCover(value) {
  if (!value) return null;
  const text = String(value).trim();
  if (/^https?:/i.test(text)) return text;
  if (text.startsWith('//')) return `https:${text}`;
  const clean = text.replace(/^\//, '');
  return clean ? `https://img1.kuwo.cn/star/albumcover/${clean}` : null;
}

function providerImportNormalizeName(provider, name, id) {
  const label = playlistProviderLabel(provider);
  const clean = providerImportPlainText(name);
  return clean || `${label}歌单 ${id || ''}`.trim();
}

async function fetchProviderImportNetease(id) {
  const url = `https://api.qijieya.cn/meting/?type=playlist&id=${encodeURIComponent(id)}&server=netease`;
  const response = await appFetch(url);
  if (!response.ok) throw new Error(`network error ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data)) throw new Error('invalid playlist');
  return {
    name: `网易云歌单 ${id}`,
    tracks: data.map((item, index) => {
      const songId = String(item.url || '').match(/[?&]id=([^&]+)/)?.[1] || `playlist-${id}-${index}`;
      return {
        uid: `netease-${songId}`,
        source: 'netease',
        songid: songId,
        title: item.name || '未知歌曲',
        artist: providerImportArtist(item.artist),
        album: '',
        cover: providerImportCover(item.pic),
        audioUrl: item.url || null,
        lrcUrl: item.lrc || null,
        detailsLoaded: Boolean(item.url),
        displayIndex: index + 1
      };
    })
  };
}

async function fetchProviderImportQQ(id) {
  let data;
  try {
    const response = await appFetch(`https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg?type=1&json=1&utf8=1&onlysong=0&disstid=${encodeURIComponent(id)}&g_tk=5381&loginUin=0&hostUin=0&format=json&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0`);
    const text = await response.text();
    try { data = JSON.parse(text); } catch (error) { data = await loadQQPlaylistJsonp(id); }
  } catch (error) {
    data = await loadQQPlaylistJsonp(id);
  }
  let playlist = data?.cdlist?.[0] || data?.data?.cdlist?.[0] || data?.data?.[0];
  if (!playlist) {
    data = await loadQQPlaylistJsonp(id);
    playlist = data?.cdlist?.[0] || data?.data?.cdlist?.[0] || data?.data?.[0];
  }
  if (!playlist) throw new Error('invalid playlist');
  const name = providerImportNormalizeName('qq', playlist.dissname, id);
  return {
    name,
    tracks: (playlist.songlist || []).map((item, index) => {
      const mid = item.songmid || item.mid || '';
      const albumMid = item.albummid || item.album?.mid || '';
      const songName = item.songname || item.name || '';
      return {
        uid: `qq-${mid || item.songid || index}`,
        source: 'qq',
        songMid: mid,
        qqId: mid,
        songid: mid,
        qqSearchKey: songName,
        keyword: songName,
        title: songName || '未知歌曲',
        artist: providerImportArtist(item.singer),
        album: item.albumname || '',
        cover: albumMid ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${albumMid}.jpg?max_age=2592000` : null,
        detailsLoaded: false,
        displayIndex: index + 1
      };
    })
  };
}

async function fetchProviderImportKuwo(id) {
  const endpoints = [
    `https://nplserver.kuwo.cn/pl.svc?op=getlistinfo&pid=${encodeURIComponent(id)}&pn=0&rn=1000&encode=utf8&keyset=pl2012&identity=kuwo&pcmp4=1&vipver=MUSIC_9.1.1.2&newver=1&content=json`,
    `https://www.kuwo.cn/api/www/playlist/playListInfo?pid=${encodeURIComponent(id)}&pn=1&rn=1000&httpsStatus=1`
  ];
  let lastError = null;
  for (const url of endpoints) {
    try {
      const response = await appFetch(url);
      if (!response.ok) throw new Error(`network error ${response.status}`);
      const text = await response.text();
      const payload = parseProviderImportJson(text);
      if (!payload) throw new Error('invalid playlist');
      const root = payload.data || payload;
      const list = root.musiclist || root.musicList || root.songs || root.list ||
        payload.musiclist || payload.list || [];
      if (!Array.isArray(list) || !list.length) throw new Error('empty playlist');
      const name = providerImportNormalizeName('kuwo',
        root.name || root.playlistName || payload.name || payload.playlistName, id);
      return {
        name,
        tracks: list.map((item, index) => {
          const rid = String(item.rid || item.musicrid || item.id || item.songid || `${id}-${index}`)
            .replace(/^MUSIC_/, '');
          const title = item.name || item.songname || item.title || item.songName || '';
          const artist = providerImportArtist(item.artist || item.singer || item.author);
          return {
            uid: `kuwo-${rid}`,
            source: 'kuwo',
            songid: rid,
            kuwoRid: rid,
            keyword: [title, artist].filter(Boolean).join(' '),
            title: title || '未知歌曲',
            artist,
            album: item.album || item.albumname || '',
            cover: providerImportKuwoCover(item.pic || item.albumpic || item.cover || item.albumPic),
            duration: normalizeTrackDuration(item.duration || item.time) || undefined,
            kuwoQualities: Array.isArray(item.qualities) ? item.qualities : undefined,
            detailsLoaded: false,
            displayIndex: index + 1
          };
        })
      };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('kuwo playlist failed');
}

const PROVIDER_IMPORT_JOOX_TOKEN = 'f84ao9lMF_q7husBWRfgUw';

function providerImportJooxTracksFromPayload(payload, keyword = '') {
  const root = payload?.data ?? payload;
  const songs = Array.isArray(root)
    ? root
    : (Array.isArray(root?.songs) ? root.songs
      : Array.isArray(root?.list) ? root.list
        : Array.isArray(root?.musiclist) ? root.musiclist
          : Array.isArray(root?.tracks) ? root.tracks
            : Array.isArray(root?.songlist) ? root.songlist : []);
  return songs.map((item, index) => {
    const songMid = item.songmid || item.songMid || item.mid || item.song_id || '';
    const songId = item.songid || item.songId || item.id || songMid || (index + 1);
    const title = item['歌曲名称'] || item.name || item.title || item.songname || item.songName || '';
    const artist = providerImportArtist(item['歌手'] || item.artist || item.singer || item.author);
    return {
      uid: `joox-${songMid || songId}`,
      source: 'joox',
      displayIndex: index + 1,
      keyword,
      jooxIndex: index + 1,
      jooxSongMid: songMid,
      jooxSongId: songId,
      songid: songId,
      title: title || '未知歌曲',
      artist,
      album: item['专辑'] || item.album || item.albumname || '',
      duration: normalizeTrackDuration(item['歌曲时长'] ?? item['时长'] ?? item.duration ?? item.interval) || undefined,
      cover: providerImportCover(item.cover || item.pic || item.artwork || item.albumArt),
      audioUrl: null,
      lrc: item['歌词内容'] || item.lyrics || null,
      lrcUrl: null,
      detailsLoaded: false,
      quality: null,
      qualityLabel: null
    };
  });
}

async function fetchProviderImportJoox(id) {
  const endpoints = [
    `https://apicx.asia/api/joox_playlist?msg=${encodeURIComponent(id)}&token=${encodeURIComponent(PROVIDER_IMPORT_JOOX_TOKEN)}&br=4`,
    `https://apicx.asia/api/joox_playlist?msg=${encodeURIComponent(id)}&token=${encodeURIComponent(PROVIDER_IMPORT_JOOX_TOKEN)}`
  ];
  let lastError = null;
  for (const url of endpoints) {
    try {
      const response = await appFetch(url);
      if (!response.ok) throw new Error(`network error ${response.status}`);
      const payload = parseProviderImportJson(await response.text());
      if (!payload) throw new Error('invalid playlist');
      const root = payload.data ?? payload;
      const tracks = providerImportJooxTracksFromPayload(payload, '');
      if (!tracks.length) throw new Error('empty playlist');
      const name = providerImportNormalizeName('joox',
        root?.name || root?.title || payload?.name || payload?.title, id);
      return { name, tracks };
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error('JOOX 歌单暂时无法直接读取，请在输入框填写关键词后点击“搜索歌曲导入”');
}

async function fetchProviderImportMusicFreeTopList(entry) {
  if (!entry) throw new Error('请选择 MusicFree 榜单');
  const detail = await callMusicFreePlugin('topListDetail', entry.plugin.id, {
    item: entry.list,
    page: 1
  });
  const songs = providerImportMusicFreeSongs(detail);
  if (!songs.length) throw new Error('该榜单没有歌曲');
  return {
    name: `${entry.pluginName} · ${entry.list?.title || '榜单'}`,
    tracks: songs.map((item, index) => providerImportMusicFreeTrack(entry.plugin, item, index,
      entry.list?.title || ''))
  };
}

function providerImportMusicFreeSongs(payload) {
  if (Array.isArray(payload)) return payload;
  const root = payload?.data ?? payload;
  if (Array.isArray(root)) return root;
  if (Array.isArray(root?.data)) return root.data;
  if (Array.isArray(root?.list)) return root.list;
  if (Array.isArray(root?.songs)) return root.songs;
  return [];
}

function providerImportMusicFreeTrack(plugin, item, index, keyword) {
  const sourceId = String(item?.id ?? item?.songmid ?? item?.songId ?? item?.mid ?? index);
  const artists = item?.artist ?? item?.artists ?? item?.singer ?? item?.author ?? '';
  const artist = Array.isArray(artists)
    ? artists.map(value => typeof value === 'string' ? value : (value?.name || '')).filter(Boolean).join(' / ')
    : (typeof artists === 'object' ? (artists?.name || '') : String(artists || ''));
  return {
    uid: `musicfree-${plugin.id}-${sourceId}`,
    source: 'musicfree',
    displayIndex: index + 1,
    keyword,
    songid: sourceId,
    title: item?.title || item?.name || item?.songName || item?.musicName || '未知歌曲',
    artist,
    album: typeof item?.album === 'string' ? item.album : (item?.album?.name || ''),
    cover: item?.artwork || item?.cover || item?.pic || item?.albumArt || null,
    duration: normalizeTrackDuration(item?.duration, true) || undefined,
    audioUrl: null,
    audioHeaders: null,
    lrc: null,
    lrcUrl: null,
    detailsLoaded: false,
    quality: null,
    qualityLabel: null,
    musicFreePluginId: plugin.id,
    musicFreeSourceName: plugin.name,
    musicFreeItem: item
  };
}

async function fetchProviderPlaylist(provider, id) {
  if (provider === 'netease') return await fetchProviderImportNetease(id);
  if (provider === 'qq') return await fetchProviderImportQQ(id);
  if (provider === 'kuwo') return await fetchProviderImportKuwo(id);
  if (provider === 'joox') return await fetchProviderImportJoox(id);
  throw new Error('未知歌单来源');
}

function commitProviderImportedPlaylist(provider, { name, tracks, sourceId }) {
  const label = playlistProviderLabel(provider);
  if (!Array.isArray(tracks) || !tracks.length) throw new Error('empty playlist');
  const playlistAddedAt = Date.now();
  const normalized = tracks.map((track, index) => ({
    ...track,
    uid: track.uid || `${provider}-${sourceId || playlistAddedAt}-${index}`,
    displayIndex: track.displayIndex || index + 1,
    playlistAddedAt: track.playlistAddedAt || playlistAddedAt
  }));
  const playlist = {
    id: `pl-${provider}-${sourceId || playlistAddedAt}-${Date.now()}`,
    name: name || `${label}歌单`,
    tracks: normalized
  };
  normalized.forEach(track => state.trackMap.set(track.uid, track));
  state.playlists.unshift(playlist);
  state.selectedPlaylistId = playlist.id;
  rebuildLibraryTrackMap();
  renderPlaylistOptions();
  if (dom.playlistHeaderSelect) dom.playlistHeaderSelect.value = playlist.id;
  state.playContext = { type: 'playlist', index: -1, playlistId: playlist.id };
  saveLibraryToStorage();
  selectLibrary('playlist', playlist.id);
  if (typeof syncPlaylistHeaderSelectWidth === 'function') syncPlaylistHeaderSelectWidth();
  providerImportSetStatusSafe(`已导入 ${normalized.length} 首歌曲`, 'success');
  setPlaylistImportBusy(false);
  closeProviderPlaylistImport();
  showToast(`已导入 ${normalized.length} 首歌曲`);
}

async function importProviderPlaylist(provider, rawInput) {
  provider = normalizeProviderImportProvider(provider);
  if (rawInput === undefined) {
    openProviderPlaylistImport(provider);
    return false;
  }
  const label = playlistProviderLabel(provider);
  const modalOpen = providerImportIsOpen();
  if (providerImportBusy) return false;
  const id = extractProviderPlaylistId(provider, rawInput);
  if (!id) {
    const message = '没有识别到有效的歌单 ID，请检查链接或数字 ID';
    if (modalOpen) providerImportSetStatusSafe(message, 'error');
    else showToast(message);
    return false;
  }
  setPlaylistImportBusy(true);
  providerImportSetStatusSafe(`正在读取${label}歌单 ${id}…`, 'loading');
  showToast(`正在读取${label}歌单…`);
  try {
    const result = await fetchProviderPlaylist(provider, id);
    commitProviderImportedPlaylist(provider, { ...result, sourceId: id });
    return true;
  } catch (error) {
    console.error(`${provider} playlist import failed`, error);
    const message = provider === 'joox'
      ? (error?.message || 'JOOX 歌单读取失败，请改用关键词搜索歌曲导入')
      : `${label}歌单读取失败，请确认链接公开，或导入歌单 JSON`;
    if (modalOpen) providerImportSetStatusSafe(message, 'error');
    else showToast(message);
    return false;
  } finally {
    setPlaylistImportBusy(false);
  }
}

async function searchProviderImportNeteasePlaylists(keyword) {
  const body = new URLSearchParams({
    s: keyword, type: '1000', limit: '20', offset: '0'
  }).toString();
  const response = await musicFreeHostRequest({
    url: 'https://music.163.com/api/cloudsearch/pc',
    method: 'POST',
    timeoutMs: 9000,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      Referer: 'https://music.163.com/'
    },
    body
  });
  if (response.status >= 400) throw new Error(`netease playlist search HTTP ${response.status}`);
  const payload = parseProviderImportJson(response.body);
  const lists = payload?.result?.playlists || payload?.playlists || [];
  return (Array.isArray(lists) ? lists : []).map(item => ({
    kind: 'playlist',
    provider: 'netease',
    id: String(item.id || ''),
    title: providerImportPlainText(item.name || '未命名歌单'),
    cover: providerImportCover(item.coverImgUrl || item.cover || item.pic),
    subtitle: ['歌单', item.trackCount ? `${item.trackCount} 首` : '',
      item.creator?.nickname || ''].filter(Boolean).join(' · ')
  })).filter(item => item.id);
}

async function searchProviderImportQQPlaylists(keyword) {
  const params = new URLSearchParams({
    ct: '24', qqmusic_ver: '1298', new_json: '1', remoteplace: 'txt.yqq.playlist',
    t: '8', aggr: '1', cr: '1', catZhida: '1', lossless: '0', flag_qc: '0',
    p: '1', n: '20', w: keyword, g_tk: '5381', loginUin: '0', hostUin: '0',
    format: 'json', inCharset: 'utf8', outCharset: 'utf-8', notice: '0',
    platform: 'yqq.json', needNewCode: '0'
  });
  const response = await musicFreeHostRequest({
    url: `https://c.y.qq.com/soso/fcgi-bin/client_search_cp?${params}`,
    method: 'GET',
    timeoutMs: 9000,
    headers: { Referer: 'https://y.qq.com/' }
  });
  if (response.status >= 400) throw new Error(`qq playlist search HTTP ${response.status}`);
  const payload = parseProviderImportJson(response.body);
  const rawLists = payload?.data?.playlist?.list || payload?.data?.playlist?.data?.list ||
    payload?.data?.playlist || payload?.playlist?.list || payload?.data?.list || [];
  const lists = Array.isArray(rawLists) ? rawLists : [];
  return lists.map(item => ({
    kind: 'playlist',
    provider: 'qq',
    id: String(item.disstid || item.dissid || item.tid || item.id || item.playlistId || ''),
    title: providerImportPlainText(item.dissname || item.name || item.title || '未命名歌单'),
    cover: providerImportCover(item.imgurl || item.logo || item.cover || item.pic),
    subtitle: ['歌单', item.songnum || item.song_count || item.trackCount
      ? `${item.songnum || item.song_count || item.trackCount} 首` : '',
      item.creator?.name || item.nickname || ''].filter(Boolean).join(' · ')
  })).filter(item => item.id);
}

async function searchProviderImportKuwoPlaylists(keyword) {
  const url = `https://search.kuwo.cn/r.s?all=${encodeURIComponent(keyword)}&ft=playlist&itemset=web_2013&client=kt&pn=0&rn=20&rformat=json&encoding=utf8`;
  const response = await appFetch(url);
  if (!response.ok) throw new Error(`kuwo playlist search HTTP ${response.status}`);
  const payload = parseProviderImportJson(await response.text());
  const lists = payload?.abslist || payload?.playlist?.list || payload?.playlist ||
    payload?.data?.list || payload?.data?.playlist || [];
  return (Array.isArray(lists) ? lists : []).map(item => ({
    kind: 'playlist',
    provider: 'kuwo',
    id: String(item.playlistid || item.playlistId || item.pid || item.id || item.musiclistid || ''),
    title: providerImportPlainText(item.name || item.title || item.playlistname || '未命名歌单'),
    cover: providerImportKuwoCover(item.pic || item.cover || item.img),
    subtitle: ['歌单', item.songnum || item.songcount || item.total
      ? `${item.songnum || item.songcount || item.total} 首` : '',
      item.nickname || item.uname || item.artist || ''].filter(Boolean).join(' · ')
  })).filter(item => item.id);
}

async function searchProviderImportSongs(provider, keyword) {
  const previousResults = state.searchResults;
  const previousTrackMap = state.trackMap;
  const results = [];
  state.searchResults = results;
  state.trackMap = new Map();
  try {
    if (provider === 'netease') await searchNetease(keyword, 1, 12);
    else if (provider === 'qq') await searchQQ(keyword, 1, 12);
    else if (provider === 'kuwo') await searchKuwo(keyword, 1, 12);
    else if (provider === 'joox') await searchJoox(keyword, 12);
    return results.slice();
  } finally {
    state.searchResults = previousResults;
    state.trackMap = previousTrackMap;
  }
}

function providerImportSongResults(provider, tracks, keyword) {
  const label = playlistProviderLabel(provider);
  return tracks.map(track => ({
    kind: 'song',
    provider,
    track,
    title: track.title || '未知歌曲',
    cover: track.cover || null,
    subtitle: [track.artist, track.album].filter(Boolean).join(' · ') || `${label} 单曲`
  }));
}

async function searchProviderImportResults(provider, keyword) {
  if (provider === 'joox') {
    const songs = await searchProviderImportSongs('joox', keyword);
    return providerImportSongResults('joox', songs, keyword);
  }
  if (provider === 'netease') {
    try {
      const playlists = await searchProviderImportNeteasePlaylists(keyword);
      if (playlists.length) return playlists;
    } catch (error) {
      console.warn('netease playlist search fallback', error);
    }
    const songs = await searchProviderImportSongs('netease', keyword);
    return providerImportSongResults('netease', songs, keyword);
  }
  if (provider === 'qq') {
    try {
      const playlists = await searchProviderImportQQPlaylists(keyword);
      if (playlists.length) return playlists;
    } catch (error) {
      console.warn('qq playlist search fallback', error);
    }
    const songs = await searchProviderImportSongs('qq', keyword);
    return providerImportSongResults('qq', songs, keyword);
  }
  if (provider === 'kuwo') {
    try {
      const playlists = await searchProviderImportKuwoPlaylists(keyword);
      if (playlists.length) return playlists;
    } catch (error) {
      console.warn('kuwo playlist search fallback', error);
    }
    const songs = await searchProviderImportSongs('kuwo', keyword);
    return providerImportSongResults('kuwo', songs, keyword);
  }
  return [];
}

function renderProviderImportResults() {
  const wrap = $('playlist-import-results');
  if (!wrap) return;
  wrap.replaceChildren();
  if (!providerImportSearchResults.length) {
    wrap.hidden = true;
    return;
  }
  wrap.hidden = false;
  providerImportSearchResults.forEach(result => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'playlist-import-result';
    button.disabled = providerImportBusy;
    if (result.cover) {
      const image = document.createElement('img');
      image.src = result.cover;
      image.alt = '';
      image.loading = 'lazy';
      image.addEventListener('error', () => image.remove());
      button.appendChild(image);
    }
    const copy = document.createElement('span');
    const strong = document.createElement('strong');
    strong.textContent = result.title || '未命名';
    const small = document.createElement('small');
    small.textContent = result.subtitle || '';
    copy.append(strong, small);
    button.appendChild(copy);
    button.addEventListener('click', () => {
      if (providerImportBusy) return;
      void importProviderImportResult(result);
    });
    wrap.appendChild(button);
  });
}

async function importProviderImportResult(result) {
  if (!result || providerImportBusy) return;
  if (result.kind === 'playlist') {
    await importProviderPlaylist(result.provider, result.id);
    return;
  }
  if (result.kind === 'song') {
    const provider = normalizeProviderImportProvider(result.provider);
    const keyword = providerImportLastKeyword || '';
    const tracks = result.tracks || (result.track ? [result.track] : []);
    if (!tracks.length) return;
    setPlaylistImportBusy(true);
    providerImportSetStatusSafe(`正在导入${playlistProviderLabel(provider)}歌曲…`, 'loading');
    try {
      const name = `${playlistProviderLabel(provider)}搜索 · ${keyword || result.title || '歌单'}`;
      commitProviderImportedPlaylist(provider, {
        name,
        tracks,
        sourceId: `search-${Date.now()}`
      });
    } catch (error) {
      console.error('playlist search import failed', error);
      providerImportSetStatusSafe(error?.message || '导入失败，请重试', 'error');
      setPlaylistImportBusy(false);
    }
  }
}

async function searchAndRenderProviderImport(provider, keyword) {
  provider = normalizeProviderImportProvider(provider);
  if (providerImportBusy) return;
  const label = playlistProviderLabel(provider);
  setPlaylistImportBusy(true);
  providerImportSearchResults = [];
  providerImportLastKeyword = keyword;
  renderProviderImportResults();
  providerImportSetStatusSafe(`正在搜索${label}歌单…`, 'loading');
  try {
    const results = await searchProviderImportResults(provider, keyword);
    providerImportSearchResults = results;
    renderProviderImportResults();
    if (!results.length) {
      providerImportSetStatusSafe(
        `没有识别到有效的歌单 ID，也没有搜索到可导入的${label}结果`, 'error');
    } else {
      providerImportSetStatusSafe(`找到 ${results.length} 个结果，点击即可导入`, 'success');
    }
  } catch (error) {
    console.warn(`${provider} playlist search failed`, error);
    providerImportSetStatusSafe(
      `没有识别到有效的歌单 ID 或可导入的${label}搜索结果`, 'error');
  } finally {
    setPlaylistImportBusy(false);
  }
}

async function submitPlaylistImportSearch() {
  const provider = normalizeProviderImportProvider(pendingPlaylistImportProvider || 'netease');
  if (providerImportBusy) return;
  if (provider === 'musicfree') {
    await loadProviderImportMusicFreeLists(true);
    return;
  }
  const input = $('playlist-import-input');
  const value = input?.value.trim() || '';
  if (!value) {
    providerImportSetStatusSafe('请先输入歌单链接、歌单 ID 或搜索关键词', 'error');
    input?.focus();
    return;
  }
  const id = extractProviderPlaylistId(provider, value);
  if (id) {
    await importProviderPlaylist(provider, value);
    return;
  }
  if (!looksLikeProviderImportKeyword(provider, value)) {
    providerImportSetStatusSafe('没有识别到有效的歌单 ID，请检查链接或数字 ID', 'error');
    input?.focus();
    return;
  }
  await searchAndRenderProviderImport(provider, value);
}

async function submitProviderPlaylistImport() {
  const provider = normalizeProviderImportProvider(pendingPlaylistImportProvider || 'netease');
  if (providerImportBusy) return;
  if (provider === 'musicfree') {
    await importProviderImportMusicFreeSelection();
    return;
  }
  const input = $('playlist-import-input');
  const value = input?.value.trim() || '';
  if (!value) {
    providerImportSetStatusSafe('请先粘贴歌单分享链接或歌单 ID', 'error');
    input?.focus();
    return;
  }
  const id = extractProviderPlaylistId(provider, value);
  if (id) {
    await importProviderPlaylist(provider, value);
    return;
  }
  if (!looksLikeProviderImportKeyword(provider, value)) {
    providerImportSetStatusSafe('没有识别到有效的歌单 ID，请检查链接或数字 ID', 'error');
    input?.focus();
    return;
  }
  await searchAndRenderProviderImport(provider, value);
}

async function loadProviderImportMusicFreeLists(force = false) {
  const panel = providerImportEnsureMusicFreePanel();
  if (!panel) return;
  if (providerImportMusicFreeLoading) return;
  if (!force && providerImportMusicFreeEntries.length) {
    if (panel.select.options.length) {
      panel.select.disabled = providerImportBusy;
      const confirm = $('playlist-import-confirm');
      const entry = providerImportMusicFreeEntries[providerImportMusicFreeSelected];
      if (confirm) confirm.disabled = providerImportBusy || !entry;
      panel.hint.textContent = entry
        ? `${entry.pluginName} · ${entry.list?.title || '榜单'}`
        : '请选择一个榜单后导入';
      return;
    }
  }
  providerImportMusicFreeLoading = true;
  providerImportMusicFreeEntries = [];
  providerImportMusicFreeSelected = -1;
  panel.select.replaceChildren();
  panel.select.disabled = true;
  panel.hint.textContent = '正在读取 MusicFree 榜单…';
  const confirm = $('playlist-import-confirm');
  if (confirm) confirm.disabled = true;
  const plugins = typeof installedMusicFreePlugins === 'function'
    ? installedMusicFreePlugins()
    : [];
  if (!plugins.length) {
    providerImportMusicFreeLoading = false;
    providerImportMusicFreeEntries = [];
    panel.select.disabled = true;
    panel.hint.textContent = '尚未导入 MusicFree 音源，请先在音源管理中导入音源。';
    if (confirm) confirm.disabled = true;
    providerImportSetStatusSafe('尚未导入 MusicFree 音源，请先在音源管理中导入音源。', 'error');
    return;
  }
  const groups = [];
  try {
    for (const plugin of plugins) {
      let topLists = [];
      try {
        topLists = await callMusicFreePlugin('topLists', plugin.id);
      } catch (error) {
        console.warn(`MusicFree top lists unavailable (${plugin.name})`, error);
        continue;
      }
      const lists = Array.isArray(topLists)
        ? topLists
        : (Array.isArray(topLists?.data) ? topLists.data : []);
      const entries = lists.map(list => ({
        plugin,
        pluginName: plugin.name || plugin.id,
        list
      }));
      if (entries.length) groups.push({ plugin, entries });
    }
  } finally {
    providerImportMusicFreeLoading = false;
  }
  if (normalizeProviderImportProvider(pendingPlaylistImportProvider || 'netease') !== 'musicfree') return;
  panel.select.replaceChildren();
  groups.forEach(group => {
    const optgroup = document.createElement('optgroup');
    optgroup.label = group.plugin.name || group.plugin.id;
    group.entries.forEach(entry => {
      providerImportMusicFreeEntries.push(entry);
      const option = document.createElement('option');
      option.value = String(providerImportMusicFreeEntries.length - 1);
      option.textContent = entry.list?.title || entry.list?.name || '未命名榜单';
      optgroup.appendChild(option);
    });
    panel.select.appendChild(optgroup);
  });
  if (!providerImportMusicFreeEntries.length) {
    panel.select.disabled = true;
    panel.hint.textContent = '已导入的 MusicFree 音源没有提供可用榜单。';
    providerImportSetStatusSafe('已导入的 MusicFree 音源没有提供可用榜单。', 'error');
    if (confirm) confirm.disabled = true;
    return;
  }
  panel.select.disabled = providerImportBusy;
  providerImportMusicFreeSelected = 0;
  panel.select.value = '0';
  const first = providerImportMusicFreeEntries[0];
  panel.hint.textContent = `${first.pluginName} · ${first.list?.title || '榜单'}`;
  if (confirm) confirm.disabled = providerImportBusy;
  providerImportSetStatusSafe(`已读取 ${providerImportMusicFreeEntries.length} 个 MusicFree 榜单，选择后导入`, 'idle');
}

async function importProviderImportMusicFreeSelection() {
  if (providerImportBusy) return;
  const entry = providerImportMusicFreeEntries[providerImportMusicFreeSelected];
  if (!entry) {
    providerImportSetStatusSafe('请选择 MusicFree 榜单；若列表为空请先导入音源。', 'error');
    return;
  }
  setPlaylistImportBusy(true);
  providerImportSetStatusSafe(`正在读取 MusicFree 榜单：${entry.list?.title || ''}…`, 'loading');
  try {
    const result = await fetchProviderImportMusicFreeTopList(entry);
    commitProviderImportedPlaylist('musicfree', {
      ...result,
      sourceId: `${entry.plugin.id}-${Date.now()}`
    });
  } catch (error) {
    console.error('MusicFree top list import failed', error);
    providerImportSetStatusSafe(error?.message || 'MusicFree 榜单读取失败，请重试', 'error');
    setPlaylistImportBusy(false);
  }
}

function setupProviderPlaylistImportControls() {
  const searchButton = $('playlist-import-search');
  if (searchButton && !searchButton.dataset.providerImportBound) {
    searchButton.dataset.providerImportBound = '1';
    searchButton.addEventListener('click', () => { void submitPlaylistImportSearch(); });
  }
  providerImportEnsureMusicFreePanel();
  const modal = $('playlist-import-modal');
  if (modal && !modal.dataset.providerImportBound) {
    modal.dataset.providerImportBound = '1';
    modal.addEventListener('click', event => {
      if (event.target === modal) closeProviderPlaylistImport();
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupProviderPlaylistImportControls);
} else {
  setupProviderPlaylistImportControls();
}
