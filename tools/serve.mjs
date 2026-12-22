import http from 'http';import fs from 'fs';import path from 'path';
const root=process.argv[2]||process.cwd();const port=+(process.argv[3]||8899);
const MIME={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.mjs':'text/javascript;charset=utf-8','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.glb':'model/gltf-binary','.gltf':'model/gltf+json','.bin':'application/octet-stream','.hdr':'application/octet-stream','.woff2':'font/woff2','.ttf':'font/ttf'};
http.createServer((req,res)=>{
  if(req.method==='POST'){
    let body='';req.on('data',c=>body+=c);
    req.on('end',()=>{
      const u=new URL(req.url,'http://x');
      if(u.pathname.startsWith('/shot')){
        const name=(u.searchParams.get('name')||'shot').replace(/[^\w.-]/g,'_');
        const b64=body.replace(/^data:image\/\w+;base64,/,'');
        fs.mkdirSync(root+'/verify',{recursive:true});
        fs.writeFileSync(root+'/verify/'+name+'.png',Buffer.from(b64,'base64'));
        console.log('SHOT',name,Buffer.from(b64,'base64').length);
      } else if(u.pathname.startsWith('/log')){
        fs.mkdirSync(root+'/verify',{recursive:true});
        fs.appendFileSync(root+'/verify/console.log',body+'\n');
        console.log('LOG',body.slice(0,400));
      }
      res.writeHead(200,{'Access-Control-Allow-Origin':'*'});res.end('ok');
    });
    return;
  }
 let p=decodeURIComponent(req.url.split('?')[0]); if(p==='/')p='/index.html';
 const f=path.join(root,p);
 fs.readFile(f,(e,d)=>{ if(e){ console.log('404',p); res.writeHead(404);res.end('404 '+p);return;}
  res.writeHead(200,{'Content-Type':MIME[path.extname(f).toLowerCase()]||'application/octet-stream','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});res.end(d);});
}).listen(port,'0.0.0.0',()=>console.log('serving '+root+' on '+port));
