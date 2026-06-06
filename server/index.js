const express = require('express');
const ViteExpress = require('vite-express');
const path = require('path');
const { searchContent, getGlbInfo, processModel } = require('./api');

const app = express();
app.use(express.json());

app.post('/api/search', async (req, res) => {
  try {
    const { keyword, page, level1, level2, tags, orderBy } = req.body;
    const result = await searchContent({ keyword, page, level1, level2, tags, orderBy });
    res.json(result);
  } catch (err) {
    res.json({ items: [], totalPages: 0, error: err.message });
  }
});

app.get('/api/categories', async (req, res) => {
  try {
    const { getCategories } = require('./api');
    const result = await getCategories();
    res.json(result);
  } catch (err) {
    res.json({ error: err.message });
  }
});

const OUTPUT_DIR = path.resolve(__dirname, '..', 'output');

app.get('/api/output-dir', (req, res) => {
  res.json({ path: OUTPUT_DIR });
});

app.post('/api/download', async (req, res) => {
  const { cid, urlName, mode, type, dummyActorId } = req.body;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const progress = (step, pct) => {
    res.write(`data: ${JSON.stringify({ step, pct: pct ?? null })}\n\n`);
  };

  try {
    const result = await processModel({ cid, urlName, mode, type, dummyActorId, outputDir: OUTPUT_DIR, progress });
    res.write(`data: ${JSON.stringify({ done: true, outputDir: result.outputDir })}\n\n`);
  } catch (err) {
    res.write(`data: ${JSON.stringify({ error: err.message })}\n\n`);
  }
  res.end();
});

const PORT = 3939;
ViteExpress.listen(app, PORT, () => {
  console.log(`\n  ActorCore Ripper running at: http://localhost:${PORT}`);
  console.log(`  Output folder: ${OUTPUT_DIR}\n`);
  import('open').then(m => m.default(`http://localhost:${PORT}`));
});
