import { readFileSync } from 'node:fs'

// The returned file needs only a browser. All evidence is data, never executable markup.
export function renderReader({clip,wav,cover,report}) {
  const data={
    clip:clip.toString('base64'),wav:wav.toString('base64'),cover:cover.toString('base64'),
    report:JSON.stringify(report).replaceAll('<','\\u003c')
  }
  return readFileSync(new URL('./video175.html',import.meta.url),'utf8')
    .replace(/@@(clip|wav|cover|report)@@/g,(_,key)=>data[key])
}
