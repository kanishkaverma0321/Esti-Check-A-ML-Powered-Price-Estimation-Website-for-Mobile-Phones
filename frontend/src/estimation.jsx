// src/Estimation.jsx
import React, { useState, useEffect, useRef } from 'react';
import axios from 'axios';
import { Search, ExternalLink, Loader2, Tag, Smartphone, CheckCircle, ChevronDown, ShoppingBag } from 'lucide-react';
import { POPULAR_PHONES } from './constants/popularPhones';

function labelColor(label) {
  if (label === 'Best Deal') return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  if (label === 'Overpriced') return 'bg-rose-100 text-rose-800 border-rose-200';
  return 'bg-indigo-100 text-indigo-800 border-indigo-200';
}

export default function Estimation() {
  const [query, setQuery] = useState('');
  const [storage, setStorage] = useState('');
  const [variant, setVariant] = useState('');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  // Autocomplete State
  const [suggestions, setSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const wrapperRef = useRef(null);

  // Handle outside click to close dropdown
  useEffect(() => {
    function handleClickOutside(event) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setShowSuggestions(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [wrapperRef]);

  // Filter suggestions
  useEffect(() => {
    if (query.length > 1) {
      const filtered = POPULAR_PHONES.filter(phone =>
        phone.toLowerCase().includes(query.toLowerCase()) &&
        phone.toLowerCase() !== query.toLowerCase()
      ).slice(0, 5); // Limit to 5 suggestions
      setSuggestions(filtered);
      // Only show if we have suggestions and the user is typing (logic handled in input/focus)
    } else {
      setSuggestions([]);
      setShowSuggestions(false);
    }
  }, [query]);

  const handleInputChange = (e) => {
    setQuery(e.target.value);
    setShowSuggestions(true);
  };

  const handleSuggestionClick = (phone) => {
    setQuery(phone);
    setShowSuggestions(false);
  };

  async function onSearch(e) {
    if (e) e.preventDefault();
    setLoading(true); setError(null); setData(null); setShowSuggestions(false);
    try {
      const res = await axios.post('http://127.0.0.1:8000/api/search', { query, variant, storage });
      setData(res.data);
    } catch (err) {
      setError('Failed to fetch. Is backend running?');
    } finally {
      setLoading(false);
    }
  }

  function getBestOffer(respData) {
    if (!respData) return null;
    if (respData.best_offer) return respData.best_offer;
    const offers = Array.isArray(respData.offers) ? respData.offers : [];
    const priced = offers.filter(o => o && typeof o.price === 'number' && !isNaN(o.price));
    if (!priced.length) return null;
    return priced.reduce((best, cur) => (best == null || cur.price < best.price) ? cur : best, null);
  }

  const best = getBestOffer(data);

  return (
    <div className="min-h-screen pt-32 pb-20 px-4 sm:px-6 lg:px-8 font-sans">
      <div className="max-w-5xl mx-auto">

        {/* Header */}
        <div className="text-center mb-12 animate-fade-in">
          <div className="inline-flex p-4 bg-white/30 backdrop-blur-md rounded-2xl shadow-xl shadow-indigo-500/10 mb-6 ring-1 ring-white/50">
            <Smartphone className="w-10 h-10 text-indigo-600" />
          </div>
          <h1 className="text-5xl md:text-6xl font-extrabold text-slate-900 tracking-tight mb-4">
            <span className="bg-clip-text text-transparent bg-gradient-to-r from-indigo-600 via-violet-600 to-indigo-600">
              Esti-Check
            </span>
          </h1>
          <p className="text-xl text-slate-600 font-medium max-w-2xl mx-auto leading-relaxed">
            AI-Powered Price Estimation & Market Comparison across major platforms.
          </p>
        </div>

        {/* Search Card */}
        <div className="bg-white/70 backdrop-blur-xl rounded-3xl shadow-2xl shadow-indigo-500/10 border border-white/50 p-2 mb-12 transition-all hover:shadow-indigo-500/20 duration-500 animate-slide-up relative z-20">
          <form onSubmit={onSearch} className="flex flex-col md:flex-row gap-2 bg-white/50 p-2 rounded-2xl border border-white/60">

            {/* Query Input with Autocomplete */}
            <div className="flex-1 relative group" ref={wrapperRef}>
              <div className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-indigo-500 transition-colors">
                <Search className="w-5 h-5" />
              </div>
              <input
                value={query}
                onChange={handleInputChange}
                onFocus={() => { if (suggestions.length > 0) setShowSuggestions(true); }}
                className="w-full pl-12 pr-4 py-4 rounded-xl border border-transparent bg-transparent text-slate-800 font-medium placeholder:text-slate-400 focus:bg-white focus:shadow-lg focus:shadow-indigo-500/5 outline-none transition-all"
                placeholder="Product Name (e.g. iPhone 13)"
                autoComplete="off"
              />

              {/* Suggestions Dropdown */}
              {showSuggestions && suggestions.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-2 bg-white/90 backdrop-blur-xl rounded-xl border border-white/40 shadow-xl overflow-hidden z-50 animate-fade-in">
                  {suggestions.map((suggestion, idx) => (
                    <div
                      key={idx}
                      onClick={() => handleSuggestionClick(suggestion)}
                      className="px-5 py-3 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 cursor-pointer transition-colors font-medium text-sm flex items-center justify-between group"
                    >
                      {suggestion}
                      <span className="opacity-0 group-hover:opacity-100 text-indigo-400 transition-opacity">
                        <Search className="w-3 h-3" />
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Storage Select */}
            <div className="w-full md:w-48 relative group border-t md:border-t-0 md:border-l border-slate-200/60">
              <div className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-indigo-500 transition-colors">
                <ShoppingBag className="w-5 h-5" />
              </div>
              <select
                value={storage}
                onChange={e => setStorage(e.target.value)}
                className="w-full pl-12 pr-10 py-4 rounded-xl border border-transparent bg-transparent text-slate-800 font-medium appearance-none cursor-pointer focus:bg-white focus:shadow-lg focus:shadow-indigo-500/5 outline-none transition-all"
              >
                <option value="">Storage</option>
                <option value="64GB">64 GB</option>
                <option value="128GB">128 GB</option>
                <option value="256GB">256 GB</option>
                <option value="512GB">512 GB</option>
                <option value="1TB">1 TB</option>
              </select>
              <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            </div>

            {/* Variant Input */}
            <div className="flex-1 relative group border-t md:border-t-0 md:border-l border-slate-200/60">
              <div className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-indigo-500 transition-colors">
                <Tag className="w-5 h-5" />
              </div>
              <input
                value={variant}
                onChange={e => setVariant(e.target.value)}
                className="w-full pl-12 pr-4 py-4 rounded-xl border border-transparent bg-transparent text-slate-800 font-medium placeholder:text-slate-400 focus:bg-white focus:shadow-lg focus:shadow-indigo-500/5 outline-none transition-all"
                placeholder="Variant (e.g. Midnight)"
              />
            </div>

            {/* Search Button */}
            <button
              type="submit"
              disabled={loading}
              className="px-8 py-4 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-bold rounded-xl shadow-lg shadow-indigo-500/30 transition-all transform hover:scale-[1.02] active:scale-[0.98] disabled:opacity-70 disabled:cursor-not-allowed flex items-center justify-center gap-2 md:w-auto w-full"
            >
              {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Search className="w-5 h-5" />}
              <span>Search</span>
            </button>
          </form>
          {error && <div className="mt-4 mx-2 p-3 bg-rose-50/80 backdrop-blur text-rose-600 text-sm font-semibold rounded-lg border border-rose-100 flex items-center justify-center">{error}</div>}
        </div>

        {data && (
          <div className="space-y-8 animate-slide-up">

            {/* Best Price Highlight */}
            {best && (
              <div className="bg-gradient-to-br from-emerald-500 to-teal-600 rounded-3xl text-white p-8 shadow-2xl shadow-emerald-500/20 relative overflow-hidden group">
                <div className="relative z-10 flex flex-col md:flex-row justify-between items-center gap-6">
                  <div className="text-center md:text-left">
                    <div className="flex items-center gap-2 justify-center md:justify-start mb-2 opacity-90">
                      <CheckCircle className="w-5 h-5" />
                      <span className="font-semibold tracking-wide uppercase text-sm">Best Available Price</span>
                    </div>
                    <div className="text-5xl md:text-6xl font-extrabold tracking-tight mb-2">
                      ₹{Number(best.price).toLocaleString()}
                    </div>
                    <div className="text-emerald-50 font-medium text-lg">
                      Found on <span className="font-bold border-b border-emerald-300/50">{best.site}</span>
                    </div>
                  </div>

                  {best.url && (
                    <a
                      href={best.url}
                      target="_blank"
                      rel="noreferrer"
                      className="bg-white text-emerald-600 hover:bg-emerald-50 px-8 py-4 rounded-xl font-bold shadow-lg shadow-black/10 transition-all transform hover:-translate-y-1 flex items-center gap-2 group-hover:shadow-xl"
                    >
                      View Deal <ExternalLink className="w-5 h-5" />
                    </a>
                  )}
                </div>

                {/* Decorative Elements */}
                <div className="absolute top-0 right-0 -mr-20 -mt-20 w-80 h-80 rounded-full bg-white opacity-10 blur-3xl group-hover:opacity-15 transition-opacity duration-700"></div>
                <div className="absolute bottom-0 left-0 -ml-20 -mb-20 w-60 h-60 rounded-full bg-black opacity-10 blur-3xl"></div>
              </div>
            )}

            {/* List of Offers */}
            <div className="space-y-4">
              <div className="flex items-center justify-between px-2">
                <h3 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                  Top Offers
                  <span className="bg-indigo-100 text-indigo-700 text-xs px-2.5 py-0.5 rounded-full font-bold">
                    {(data.offers || []).length}
                  </span>
                </h3>
              </div>

              <div className="grid grid-cols-1 gap-4">
                {(data.offers || []).map((o, idx) => {
                  const isBest = best && o.price === best.price && (o.url ? best.url === o.url : true);
                  return (
                    <div
                      key={idx}
                      className={`group relative bg-white/80 backdrop-blur-md rounded-2xl p-5 border border-white/60 shadow-sm hover:shadow-xl hover:shadow-indigo-500/5 transition-all duration-300 transform hover:-translate-y-1 flex flex-col sm:flex-row justify-between items-center gap-4 ${isBest ? 'ring-2 ring-emerald-400 bg-emerald-50/30' : ''}`}
                    >
                      {/* Left: Site Info */}
                      <div className="flex items-center gap-5 w-full sm:w-auto">
                        <div className={`w-16 h-16 rounded-2xl flex items-center justify-center text-xl font-bold shadow-inner ${isBest ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                          {o.site.charAt(0)}
                        </div>
                        <div>
                          <h4 className="font-bold text-slate-900 text-lg group-hover:text-indigo-600 transition-colors">{o.site}</h4>
                          <div className="flex items-center gap-3 mt-1.5">
                            {o.url ? (
                              <a href={o.url} target="_blank" rel="noreferrer" className="text-sm font-semibold text-indigo-500 hover:text-indigo-700 flex items-center gap-1 bg-indigo-50 px-2 py-0.5 rounded-lg transition-colors">
                                Visit Site <ExternalLink className="w-3 h-3" />
                              </a>
                            ) : (
                              <span className="text-sm text-slate-400 italic">Link unavailable</span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Right: Price & Verdict */}
                      <div className="flex flex-col items-end gap-1 w-full sm:w-auto pl-4 border-l border-slate-100 sm:border-none">
                        <div className="text-3xl font-bold text-slate-900 tracking-tight">
                          ₹{o.price ? o.price.toLocaleString() : '—'}
                        </div>
                        <div className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wide border ${labelColor(o.label)}`}>
                          <Tag className="w-3 h-3" />
                          {o.label || 'Unknown'}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Direct Search Links */}
            {data.searchLinks && data.searchLinks.length > 0 && (
              <div className="bg-white/60 backdrop-blur-md rounded-3xl border border-white/50 p-8 shadow-lg shadow-indigo-500/5">
                <h3 className="text-lg font-bold text-slate-800 mb-6 flex items-center gap-2">
                  <Search className="w-5 h-5 text-indigo-600" />
                  Manual Search Links
                </h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  {data.searchLinks.map((link) => (
                    <a
                      key={link.site}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-6 py-4 rounded-2xl bg-white border border-slate-100 text-slate-600 font-semibold hover:border-indigo-200 hover:text-indigo-600 hover:shadow-lg hover:-translate-y-1 transition-all flex flex-col items-center justify-center gap-2 group text-center"
                    >
                      <span className="group-hover:scale-110 transition-transform duration-300">{link.site}</span>
                      <ExternalLink className="w-4 h-4 text-slate-300 group-hover:text-indigo-400" />
                    </a>
                  ))}
                </div>
              </div>
            )}

          </div>
        )}
      </div>
    </div>
  );
}
