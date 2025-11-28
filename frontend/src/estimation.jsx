// src/Estimation.jsx
import React, { useState } from 'react';
import axios from 'axios';

function labelColor(label){
  if (label === 'Best Deal') return 'best';
  if (label === 'Overpriced') return 'over';
  return 'fair';
}

export default function Estimation() {
  const [phone, setPhone] = useState('iPhone 13');
  const [variant, setVariant] = useState('128GB Midnight');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  async function onSearch(e) {
    e.preventDefault();
    setLoading(true); setError(null); setData(null);
    try {
      const res = await axios.post('http://127.0.0.1:8000/api/search', { phone, variant });
      setData(res.data);
    } catch (err) {
      setError('Failed to fetch. Is backend running?');
    } finally {
      setLoading(false);
    }
  }

  function getBestOffer(respData){
    if (!respData) return null;
    if (respData.best_offer) return respData.best_offer;
    const offers = Array.isArray(respData.offers) ? respData.offers : [];
    const priced = offers.filter(o => o && typeof o.price === 'number' && !isNaN(o.price));
    if (!priced.length) return null;
    return priced.reduce((best, cur) => (best == null || cur.price < best.price) ? cur : best, null);
  }

  const best = getBestOffer(data);

  return (
    <div className="card" style={{maxWidth:900, margin:'24px auto', padding:20, fontFamily:'Inter, Arial, sans-serif'}}>
      <h1 style={{marginBottom:12}}>📱 EstiCheck — Scraping + ML</h1>

      <form onSubmit={onSearch}>
        <div className="row" style={{display:'flex', gap:8, marginBottom:12}}>
          <input value={phone} onChange={e=>setPhone(e.target.value)} placeholder="Phone (e.g., iPhone 13)" style={{flex:2, padding:8}}/>
          <input value={variant} onChange={e=>setVariant(e.target.value)} placeholder="Variant (e.g., 128GB Midnight)" style={{flex:2, padding:8}}/>
          <button type="submit" style={{padding:'8px 12px'}}>Search</button>
        </div>
      </form>

      {loading && <p>Loading…</p>}
      {error && <p style={{color:'#ff8080'}}>{error}</p>}

      {data && (
        <div>
          {data.sku && <p><b>SKU:</b> {data.sku}</p>}

          {best ? (
            <p><b>Best price:</b> <span style={{color:'#0a7', fontWeight:700}}>₹{Number(best.price).toLocaleString()}</span> {best.site ? `· ${best.site}` : ''}</p>
          ) : (
            data.fair_price ? <p><b>Fair price:</b> ₹{data.fair_price}</p> : null
          )}

          <div style={{marginTop:12}}>
            {(data.offers||[]).map((o, idx) => {
              const cls = 'badge ' + labelColor(o.label);
              const isBest = best && o.price === best.price && (o.url ? best.url === o.url : true);
              return (
                <div className="offer" key={idx} style={{
                  display:'flex', justifyContent:'space-between', padding:12, marginBottom:8,
                  borderRadius:8, border:'1px solid #eee',
                  background:'#fff' // keep your color or change as needed
                }}>
                  <div>
                    <div style={{marginBottom:6}}>
                      <b>{o.site}</b> — {o.url ? <a href={o.url} target="_blank" rel="noreferrer">Open</a> : <span style={{color:'#888'}}>no link</span>}
                    </div>
                    <div style={{fontSize:18, fontWeight:600}}>₹{o.price} {o.currency || 'INR'}</div>
                  </div>

                  <div style={{display:'flex', flexDirection:'column', alignItems:'flex-end', justifyContent:'center'}}>
                    <div className={cls} style={{
                      padding:'6px 8px', borderRadius:6, color:'#fff', fontWeight:700,
                      background: o.label === 'Best Deal' ? '#16a34a' : (o.label === 'Overpriced' ? '#dc2626' : '#6b7280')
                    }}>
                      {o.label || '—'}
                    </div>
                    {isBest && <div style={{fontSize:12, color:'#666', marginTop:8}}>Best (server)</div>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
