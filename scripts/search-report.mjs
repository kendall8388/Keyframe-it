// Page-level exports only. Keep all search data out of the static site and git.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

function csv(text){
  const rows=[]
  let row=[],field='',quoted=false
  const delimiter=text.split('\n')[0].includes('\t')?'\t':','
  for(let i=0;i<=text.length;i++){
    const ch=text[i]??'\n'
    if(ch==='"'){
      if(quoted && text[i+1]==='"'){field+='"';i++}
      else quoted=!quoted
    }else if(!quoted && (ch===delimiter||ch==='\n')){
      row.push(field.trim());field=''
      if(ch==='\n'){if(row.some(Boolean))rows.push(row);row=[]}
    }else field+=ch
  }
  if(quoted)throw Error('Incomplete CSV field')
  return rows
}
export function pageMetrics(text){
  const [headers,...rows]=csv(text.replace(/^\uFEFF/,''))
  if(!headers)throw Error('Empty search report')
  const find=re=>headers.findIndex(s=>re.test(s))
  const url=find(/^(?:top |cited |landing )?(?:page|url)s?$/i)
  const metrics={clicks:find(/^clicks$/i),impressions:find(/^impressions$/i),citations:find(/^(total |ai )?citations?( count)?$/i)}
  if(url<0||Object.values(metrics).every(i=>i<0))throw Error('Choose a Pages CSV with URL and clicks, impressions or citations columns')
  const result=new Map()
  for(const row of rows){
    if(!/^https?:\/\//i.test(row[url]) && !row[url]?.startsWith('/'))continue
    const link=new URL(row[url],'https://www.keyframe.it.com/')
    if(!['www.keyframe.it.com','keyframe.it.com'].includes(link.hostname))continue
    const path=link.pathname.replace(/\/$/,'')||'/'
    const record=result.get(path)||{}
    for(const [key,i] of Object.entries(metrics)){
      if(i<0||!row[i]||row[i]==='-')continue
      const count=Number(row[i].replaceAll(',',''))
      if(!Number.isFinite(count))throw Error('Expected numeric '+key)
      record[key]=(record[key]||0)+count
    }
    result.set(path,record)
  }
  return result
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const routes=[...readFileSync('public/sitemap.xml','utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>new URL(m[1]).pathname)
  const files=process.argv.slice(2)
  if(!files.length)throw Error('Pass one or more page-level CSV exports. See SEARCH.md.')
  for(const file of files){
    const data=pageMetrics(readFileSync(file,'utf8'))
    if(!data.size)throw Error('No Keyframe.it pages found in '+file)
    console.log(file,'·',routes.filter(p=>data.has(p)).length,'of',routes.length,'public pages in report')
    console.table(routes.filter(path=>data.has(path)).map(path=>{
      const r=data.get(path)
      return {path,...r,CTR:r.impressions&&r.clicks!=null?(100*r.clicks/r.impressions).toFixed(2)+'%':'—'}
    }).sort((a,b)=>(b.impressions??b.citations??0)-(a.impressions??a.citations??0)))
  }
}
