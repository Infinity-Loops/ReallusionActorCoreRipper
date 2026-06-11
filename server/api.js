const fs = require('fs');
const path = require('path');
const { download } = require('../lib/download');
const { decryptBuffer } = require('../lib/decrypt');
const { downloadTextures } = require('../lib/textures');
const { convertGlbToFbx } = require('../lib/fbx-convert');
const { embedTextures, extractTexturesFromGlb } = require('../lib/glb-embed');

const API_BASE = 'https://api-actorcore.reallusion.com';
const PAGE_SIZE = 30;

const API_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:151.0) Gecko/20100101 Firefox/151.0',
  'Accept': '*/*',
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
  'Referer': 'https://actorcore.reallusion.com/',
  'Origin': 'https://actorcore.reallusion.com',
  'Sec-Fetch-Dest': 'empty',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Site': 'same-site',
  'Compress-Output': 'true',
  'Content-Type': 'application/json',
};

async function apiRequest(endpoint, body, method = 'POST') {
  const url = new URL(endpoint, API_BASE).toString();
  const options = { method, headers: API_HEADERS };

  if (method !== 'GET' && body) {
    options.body = typeof body === 'string' ? body : JSON.stringify(body);
  }

  const res = await fetch(url, options);
  return res.json();
}

const THUMB_CDN = 'https://actorcore-dl.reallusion.com/product-media';

async function getCategories() {
  const res = await apiRequest('/v1/Content/GetCategory', null, 'GET');
  if (res.ReturnCode !== 2) return { categories: [] };
  return res.ReturnData.cataloginfo;
}

async function searchContent({ keyword, page, level1, level2, tags, orderBy }) {
  const query = {
    PageSize: PAGE_SIZE,
    PageNo: page,
    ProductCategory: 'ic',
    Orderby: orderBy || (keyword ? 'Relevance' : 'Date DESC'),
    Level1ID: level1,
    SaleType: 1,
  };
  if (level2) query.Level2ID = level2;
  if (keyword) query.Keyword = keyword;
  if (tags && tags.length) query.TagName = tags.join(',');

  const res = await apiRequest('/v1/Content/Query', query);

  if (res.ReturnCode !== 2 || !res.ReturnData) {
    return { items: [], totalPages: 0 };
  }

  const content = res.ReturnData.content || [];
  const totalCount = res.ReturnData.generalinfo?.totalcnt || content.length;
  const totalPages = Math.ceil(totalCount / PAGE_SIZE);

  const items = content.map(item => {
    const types = item.itemtype || [];
    const isMotion = types.some(t => t === 'animation' || t === 'rlMotion');
    const isProp = types.includes('Props') || types.includes('Accessories');
    return {
      CID: item.cid,
      Name: item.name,
      UrlName: item.urlname,
      Thumbnail: item.sthumb ? `${THUMB_CDN}/${item.cid}/${item.sthumb}` : '',
      AnimatedThumb: item.dthumb ? `${THUMB_CDN}/${item.cid}/${item.dthumb}` : '',
      Tags: item.itemtype || [],
      Price: item.prc,
      ListPrice: item.lprc,
      IsHot: item.is_hot,
      IsNew: item.is_new,
      DummyActorId: item.DefaultPreviewDummy || '',
      IsMotion: isMotion,
      IsProp: isProp,
      ContentType: isProp ? 'prop' : isMotion ? 'motion' : 'actor',
    };
  });

  return { items, totalPages, totalCount };
}

const DEFAULT_DUMMY_ACTOR = 'JIC2bc567c70df227fe3';
const PROP_DUMMY_ACTOR = 'JIC35717ce156fcbaf21';

async function getGlbInfo(cid, type = 'actor', dummyActorId = '') {
  let body;

  if (type === 'actor') {
    body = {
      MainContentID: cid,
      AdditionalContentID: '',
      ConvertParameter: { Size4096: 1, FormatDefault: 1, BlendShape: 1 },
      TextureSD: false,
    };
  } else if (type === 'prop') {
    body = {
      MainContentID: PROP_DUMMY_ACTOR,
      AdditionalContentID: cid,
      ConvertParameter: { SizeDefault: 1, FormatDefault: 1, EmbedTexture: 1, ExportOnlyAccessory: 1 },
      TextureSD: false,
    };
  } else {
    body = {
      MainContentID: dummyActorId || DEFAULT_DUMMY_ACTOR,
      AdditionalContentID: cid,
      ConvertParameter: {},
      TextureSD: false,
    };
  }

  console.log(`[GLB] ${type} request:`, JSON.stringify(body));
  const res = await apiRequest('/v2/Content/GLB', body);

  if (res.ReturnCode !== 2 || !res.ReturnData) {
    throw new Error(`Failed to get GLB info for ${cid} (ReturnCode: ${res.ReturnCode})`);
  }

  console.log(`[GLB] Response: ${res.ReturnData.Name} (${res.ReturnData.UrlName})`);
  res.ReturnData._embedTexture = !!body.ConvertParameter.EmbedTexture;
  return res.ReturnData;
}

async function processModel({ cid, urlName, mode, type, dummyActorId, outputDir, progress }) {
  const emit = progress || (() => {});

  emit('Fetching model info...');
  const data = await getGlbInfo(cid, type, dummyActorId);
  const name = data.Name || urlName;

  const modelDir = path.join(outputDir, name);
  fs.mkdirSync(modelDir, { recursive: true });

  const encPath = path.join(modelDir, '_encrypted.glb');
  let lastPct = -1;
  await download(data.Url, encPath, (received, total) => {
    const pct = Math.round((received / total) * 100);
    if (pct !== lastPct) {
      lastPct = pct;
      emit(`Downloading model... ${pct}%`, pct);
    }
  });

  emit('Decrypting...');
  const decPath = path.join(modelDir, '_decrypted.glb');
  const decrypted = decryptBuffer(fs.readFileSync(encPath), data.EInfo, data.VInfo);
  fs.writeFileSync(decPath, decrypted);

  const texDir = path.join(modelDir, 'textures');
  let hasTextures = false;
  const texturesEmbeddedInGlb = data._embedTexture;

  if (texturesEmbeddedInGlb) {
    // Textures are already inside the GLB, extract them for FBX mode
    if (mode === 'fbx') {
      emit('Extracting textures...');
      fs.mkdirSync(texDir, { recursive: true });
      extractTexturesFromGlb(decPath, texDir);
      hasTextures = fs.readdirSync(texDir).length > 0;
    }
  } else if (data.Mesh) {
    // Textures are external, download them
    fs.mkdirSync(texDir, { recursive: true });
    const textureMap = await downloadTextures(data.Mesh, texDir, (current, total, texType, pct) => {
      emit(`Textures (${current + 1}/${total}) ${texType} ${pct}%`, pct);
    });
    hasTextures = Object.keys(textureMap).length > 0;
  }

  if (mode === 'fbx') {
    emit('Converting to FBX...');
    const fbxPath = path.join(modelDir, `${name}.fbx`);
    convertGlbToFbx(decPath, fbxPath, hasTextures ? texDir : null);
  } else {
    emit('Building GLB...');
    const glbPath = path.join(modelDir, `${name}.glb`);
    if (texturesEmbeddedInGlb) {
      fs.copyFileSync(decPath, glbPath);
    } else if (hasTextures) {
      embedTextures(decPath, glbPath, await downloadTextures(data.Mesh, texDir));
      fs.rmSync(texDir, { recursive: true, force: true });
    } else {
      fs.copyFileSync(decPath, glbPath);
    }
  }

  emit('Cleaning up...');
  fs.unlinkSync(encPath);
  fs.unlinkSync(decPath);

  return { outputDir: modelDir };
}

module.exports = { searchContent, getCategories, getGlbInfo, processModel };
