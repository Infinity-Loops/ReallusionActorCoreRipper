import React, { useState, useEffect, useCallback } from 'react';

const SORT_OPTIONS = [
  { value: 'Date DESC', label: 'New Releases' },
  { value: 'Hot DESC', label: 'Best Sellers' },
  { value: 'Price', label: 'Price Low-High' },
  { value: 'Price DESC', label: 'Price High-Low' },
  { value: 'Name', label: 'A-Z' },
  { value: 'OnSale', label: 'On Sale' },
];

export default function App() {
  const [categories, setCategories] = useState(null);
  const [level1, setLevel1] = useState(29);
  const [level2, setLevel2] = useState(120);
  const [query, setQuery] = useState('');
  const [orderBy, setOrderBy] = useState('Date DESC');
  const [selectedTags, setSelectedTags] = useState([]);
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState(null);
  const [downloading, setDownloading] = useState({});

  useEffect(() => {
    fetch('/api/categories').then(r => r.json()).then(setCategories);
  }, []);

  const search = useCallback(async (p = page) => {
    setLoading(true);
    const res = await fetch('/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyword: query, page: p, level1, level2, tags: selectedTags, orderBy }),
    });
    const data = await res.json();
    setItems(data.items || []);
    setTotalPages(data.totalPages || 1);
    setLoading(false);
  }, [query, level1, level2, selectedTags, orderBy, page]);

  useEffect(() => { setPage(1); search(1); }, [level1, level2, selectedTags, orderBy]);
  useEffect(() => { search(page); }, [page]);

  const handleSearch = (e) => {
    e.preventDefault();
    setPage(1);
    search(1);
  };

  const currentCategory = categories?.subcatalog?.find(c => c.id === level1);
  const subcategories = currentCategory?.subcatalog || [];
  const availableTags = currentCategory?.custom_tags || [];

  const toggleTag = (tag) => {
    setSelectedTags(prev =>
      prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
    );
  };

  const handleDownload = async (item, mode) => {
    const key = `${item.CID}-${mode}`;
    setDownloading(d => ({ ...d, [key]: 'Starting...' }));
    try {
      const res = await fetch('/api/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cid: item.CID,
          urlName: item.UrlName,
          mode,
          type: level1 === 29 ? 'actor' : 'motion',
          dummyActorId: item.DummyActorId || '',
        }),
      });

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop();

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          const msg = JSON.parse(line.slice(6));
          if (msg.step) setDownloading(d => ({ ...d, [key]: { text: msg.step, pct: msg.pct } }));
          if (msg.done) showToast(`Saved: ${msg.outputDir}`);
          if (msg.error) showToast(msg.error, true);
        }
      }
    } catch (err) {
      showToast(err.message, true);
    }
    setDownloading(d => ({ ...d, [key]: false }));
  };

  const showToast = (msg, error = false) => {
    setToast({ msg, error });
    setTimeout(() => setToast(null), 4000);
  };

  return (
    <div className="app">
      <div className="header">
        <h1>ActorCore Ripper</h1>
        <form className="search-bar" onSubmit={handleSearch}>
          <input
            type="text"
            placeholder="Search..."
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
        </form>
        <select className="sort-select" value={orderBy} onChange={e => setOrderBy(e.target.value)}>
          {SORT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>

      <div className="filters">
        <div className="tabs">
          {categories?.subcatalog?.map(cat => (
            <button
              key={cat.id}
              className={level1 === cat.id ? 'active' : ''}
              onClick={() => { setLevel1(cat.id); setLevel2(cat.subcatalog?.[0]?.id || 0); setSelectedTags([]); }}
            >
              {cat.name} <span className="count">{cat.contentcnt}</span>
            </button>
          ))}
        </div>

        {subcategories.length > 0 && (
          <div className="subcategories">
            {subcategories.filter(s => s.contentcnt > 0).map(sub => (
              <button
                key={sub.id}
                className={level2 === sub.id ? 'active' : ''}
                onClick={() => setLevel2(sub.id)}
              >
                {sub.name} ({sub.contentcnt})
              </button>
            ))}
          </div>
        )}

        {availableTags.length > 0 && (
          <div className="tag-filters">
            {availableTags.map(tag => (
              <button
                key={tag}
                className={`tag-btn ${selectedTags.includes(tag) ? 'active' : ''}`}
                onClick={() => toggleTag(tag)}
              >
                {tag}
              </button>
            ))}
          </div>
        )}
      </div>

      {loading ? (
        <div className="loading">Loading...</div>
      ) : (
        <>
          <div className="grid">
            {items.map(item => (
              <div className="card" key={item.CID}>
                <img src={item.Thumbnail} alt={item.Name} loading="lazy" />
                <div className="card-info">
                  <h3>{item.Name}</h3>
                  <div className="card-price">
                    {item.Price === 0 ? 'Free' : `$${item.Price}`}
                    {item.ListPrice > item.Price && <span className="original-price">${item.ListPrice}</span>}
                  </div>
                </div>
                <div className="card-actions">
                  {downloading[`${item.CID}-fbx`] || downloading[`${item.CID}-glb`] ? (
                    <div className="progress-container">
                      <div className="progress-text">
                        {(downloading[`${item.CID}-fbx`] || downloading[`${item.CID}-glb`])?.text || 'Starting...'}
                      </div>
                      {(downloading[`${item.CID}-fbx`] || downloading[`${item.CID}-glb`])?.pct != null && (
                        <div className="progress-bar">
                          <div className="progress-fill" style={{ width: `${(downloading[`${item.CID}-fbx`] || downloading[`${item.CID}-glb`]).pct}%` }} />
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <button className="btn btn-fbx" onClick={() => handleDownload(item, 'fbx')}>FBX</button>
                      <button className="btn btn-glb" onClick={() => handleDownload(item, 'glb')}>GLB</button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="pagination">
            <button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Prev</button>
            <span>Page {page} / {totalPages}</span>
            <button disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next</button>
          </div>
        </>
      )}

      {toast && <div className={`toast ${toast.error ? 'error' : ''}`}>{toast.msg}</div>}

      <div className="status-bar">
        <span>ActorCore Ripper</span>
        <span>{items.length} items shown</span>
      </div>
    </div>
  );
}
