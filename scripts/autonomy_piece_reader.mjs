import {readFileSync} from 'node:fs'
export function renderPiece({report,cover}) {
 const data=JSON.stringify(report).replaceAll('<','\\u003c')
 return readFileSync(new URL('./piece.html',import.meta.url),'utf8')
  .replaceAll('@@cover@@',cover.toString('base64')).replace('@@report@@',data)
}
