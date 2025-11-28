export function canonicalize(phone='', variant=''){
  const clean = s => String(s||'').toLowerCase().trim().replace(/\s+/g,' ')
  const p = clean(phone)
  const v = clean(variant)
  const storage = (v.match(/(\d+)\s?gb/)||[])[1] || '--'
  const color = (v.match(/\b(black|white|midnight|blue|pink|red|green|starlight|purple|graphite)\b/)||[])[1] || '--'
  const brand = p.split(' ')[0] || '--'
  const model = p.replace(/^\S+\s*/,'') || '--'
  return `${brand}|${model}|${storage}|--|${color}|--`
}
