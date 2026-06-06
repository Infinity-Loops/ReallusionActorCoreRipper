const fs = require('fs');

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:151.0) Gecko/20100101 Firefox/151.0',
  'Accept': '*/*',
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
  'Referer': 'https://actorcore.reallusion.com/',
  'Origin': 'https://actorcore.reallusion.com',
  'Sec-Fetch-Dest': 'empty',
  'Sec-Fetch-Mode': 'cors',
  'Sec-Fetch-Site': 'same-site',
};

async function download(url, destPath, onProgress) {
  const res = await fetch(url, { headers: HEADERS, redirect: 'follow' });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }

  const total = parseInt(res.headers.get('content-length'), 10) || 0;
  let received = 0;

  const file = fs.createWriteStream(destPath);
  const reader = res.body.getReader();

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      file.write(Buffer.from(value));
      received += value.length;

      if (total && onProgress) {
        onProgress(received, total);
      }
    }
  } finally {
    file.end();
    await new Promise(resolve => file.on('finish', resolve));
  }
}

module.exports = { download };
