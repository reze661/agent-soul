// DSH serves a single JS entry. Keep the exact same pictures and picker in the offline previews.
import {readFileSync,lstatSync} from 'node:fs'
import {journalView} from '../packages/companion-ui/daybook.mjs'
import {createWorkspace} from '../packages/companion-ui/workspace.mjs'
import {paths,nav} from '../packages/companion-ui/navigation.mjs'
import {matchesPlanTime} from '../packages/initiative/policy.mjs'
import {createNotebook} from '../packages/companion-ui/notebook.mjs'
import {createShareReview} from '../packages/companion-ui/share-review.mjs'
import {createExpressionReview} from '../packages/companion-ui/expression-review.mjs'
import {createGallery} from '../packages/companion-ui/backgrounds.mjs'
function read(name,encoding) {
  const url=new URL('../packages/'+name,import.meta.url)
  if(!lstatSync(url).isFile())throw Error('expected ordinary UI source file')
  return readFileSync(url,encoding)
}
export function buildClient(){
  const template=read('dsh-plugin/client.js','utf8')
  const shell='/* EMBED_WORKSPACE */ null'
  if(template.split(shell).length!==2)throw Error('check companion insertion point')
  const design=JSON.stringify({paths,nav,css:read('companion-ui/workspace.css','utf8')})
  const client=template.replace(shell,()=>'(root,demo)=>('+createWorkspace.toString()+')(root,demo,mount,'+design+','+journalView.toString()+')')
  const mark='/* EMBED_NOTEBOOK */ null'
  if(client.split(mark).length!==2)throw Error('check notebook insertion point')
  const bookCss=read('companion-ui/notebook.css','utf8')
  const src=client.replace(mark,()=>'(root,api,demo,workspace)=>('+createNotebook.toString()+')(root,api,demo,'+JSON.stringify(bookCss)+','+matchesPlanTime.toString()+',workspace)')
  const share='/* EMBED_SHARE */ null'
  if(src.split(share).length!==2)throw Error('check share insertion point')
  const shareCss=read('companion-ui/share-review.css','utf8')
  const reviewed=src.replace(share,()=>'(root,api,demo)=>('+createShareReview.toString()+')(root,api,demo,'+JSON.stringify(shareCss)+')')
  const expression='/* EMBED_EXPRESSION */ null'
  if(reviewed.split(expression).length!==2)throw Error('check expression insertion point')
  const expressionCss=read('companion-ui/expression-review.css','utf8')
  const withExpression=reviewed.replace(expression,()=>'(root,api,demo)=>('+createExpressionReview.toString()+')(root,api,demo,'+JSON.stringify(expressionCss)+')')
  const marker='/* EMBED_GALLERY */ null'
  if(withExpression.split(marker).length!==2)throw Error('check gallery insertion point')
  const images={}
  for(const id of ['chibi','portrait']){
    const png=read('companion-ui/'+id+'.png')
    if(png.length>5000000||png.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('invalid background PNG')
    images[id]='data:image/png;base64,'+png.toString('base64')
  }
  const css=read('companion-ui/gallery.css','utf8')
  return withExpression.replace(marker,()=> '('+createGallery.toString()+')('+JSON.stringify(images)+','+JSON.stringify(css)+')')
}
