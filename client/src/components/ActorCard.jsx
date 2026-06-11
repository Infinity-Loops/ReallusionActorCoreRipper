import React, { useState, useRef } from 'react';

export default function ActorCard({ item, onDownload, downloading }) {
  const [hovering, setHovering] = useState(false);
  const [frame, setFrame] = useState(2);
  const ref = useRef(null);

  const handleMouseMove = (e) => {
    const rect = ref.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    setFrame(Math.min(4, Math.max(0, Math.floor(x * 5))));
  };

  return (
    <div className="card">
      <div
        ref={ref}
        className="card-thumb"
        onMouseEnter={() => setHovering(true)}
        onMouseLeave={() => { setHovering(false); setFrame(2); }}
        onMouseMove={hovering ? handleMouseMove : undefined}
      >
        {hovering && item.AnimatedThumb ? (
          <div
            className="sprite-image"
            style={{
              backgroundImage: `url(${item.AnimatedThumb})`,
              backgroundPosition: `${frame * 25}% 0`,
              backgroundSize: '500% 100%',
            }}
          />
        ) : (
          <img src={item.Thumbnail} alt={item.Name} loading="lazy" />
        )}
      </div>
      <CardInfo item={item} />
      <CardActions item={item} onDownload={onDownload} downloading={downloading} />
    </div>
  );
}

function CardInfo({ item }) {
  return (
    <div className="card-info">
      <h3>{item.Name}</h3>
      <div className="card-price">
        FREE {item.Price > 0 && <span className="original-price">${item.Price}</span>}
      </div>
    </div>
  );
}

function CardActions({ item, onDownload, downloading }) {
  const fbxKey = `${item.CID}-fbx`;
  const glbKey = `${item.CID}-glb`;
  const active = downloading[fbxKey] || downloading[glbKey];

  if (active) {
    return (
      <div className="card-actions">
        <div className="progress-container">
          <div className="progress-text">{active?.text || 'Starting...'}</div>
          {active?.pct != null && (
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${active.pct}%` }} />
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="card-actions">
      <button className="btn btn-fbx" onClick={() => onDownload(item, 'fbx')}>FBX</button>
      <button className="btn btn-glb" onClick={() => onDownload(item, 'glb')}>GLB</button>
    </div>
  );
}

export { CardInfo, CardActions };
