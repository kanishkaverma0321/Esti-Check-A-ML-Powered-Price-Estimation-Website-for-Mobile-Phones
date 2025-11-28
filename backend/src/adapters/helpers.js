import * as cheerio from 'cheerio'

export function extractJsonLdPrice(html){
  const $ = cheerio.load(html)
  const blocks = $('script[type="application/ld+json"]').toArray().map(s => $(s).text())
  for (const b of blocks){
    try{
      const j = JSON.parse(b)
      const product = Array.isArray(j) ? j.find(n => n['@type'] === 'Product') : j
      const offers = product?.offers
      if (offers?.price) return num(offers.price)
      if (Array.isArray(offers)){
        const first = offers.find(o=>o.price) || offers[0]
        if (first?.price) return num(first.price)
      }
    }catch{}
  }
  return null
}

export function extractCurrency(html){
  const $ = cheerio.load(html)
  return $('meta[property="product:price:currency"]').attr('content') || 'INR'
}

export function extractRegexPrice(html){
  const rx = /₹\s*([\d,]{4,10})/g
  let best=null, m
  while ((m = rx.exec(html))){
    const val = num(m[1])
    if (!best || val < best) best = val
  }
  return best
}

export function num(s=''){
  const n = parseFloat(String(s).replace(/[^\d.]/g,''))
  return Number.isFinite(n) ? Math.round(n) : null
}
