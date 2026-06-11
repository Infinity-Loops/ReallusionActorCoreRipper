import React from 'react';
import { CardInfo, CardActions } from './ActorCard';

export default function PropCard({ item, onDownload, downloading }) {
  return (
    <div className="card">
      <div className="card-thumb">
        <img src={item.Thumbnail} alt={item.Name} loading="lazy" />
      </div>
      <CardInfo item={item} />
      <CardActions item={item} onDownload={onDownload} downloading={downloading} />
    </div>
  );
}
