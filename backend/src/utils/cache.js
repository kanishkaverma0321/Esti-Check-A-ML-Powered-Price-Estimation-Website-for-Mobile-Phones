import NodeCache from 'node-cache'
export const cache = new NodeCache({ stdTTL: 60 * 10, checkperiod: 120 })
