// sem dependências: basta "node server.js"
const http=require("http"),fs=require("fs"),path=require("path"),crypto=require("crypto");
const PORT=process.env.PORT||3000, players=new Map();
const web=http.createServer((req,res)=>{
  const u=req.url.split("?")[0];
  if(u!=="/"&&u!=="/index.html"){res.writeHead(404);return res.end()}
  fs.readFile(path.join(__dirname,"index.html"),(e,d)=>{res.writeHead(e?500:200,{"Content-Type":"text/html; charset=utf-8"});res.end(e?"Erro":d)});
});
function frame(s,op,data){
  const n=data.length;let h;
  if(n<126)h=Buffer.from([128|op,n]);
  else if(n<65536){h=Buffer.from([128|op,126,0,0]);h.writeUInt16BE(n,2)}
  else{h=Buffer.alloc(10);h[0]=128|op;h[1]=127;h.writeBigUInt64BE(BigInt(n),2)}
  if(!s.destroyed)s.write(Buffer.concat([h,data]));
}
const send=(p,o)=>frame(p.s,1,Buffer.from(JSON.stringify(o)));
function message(id,text){
  let m;try{m=JSON.parse(text)}catch{return}
  if(m&&m.presence&&typeof m.presence==="object")players.get(id).presence=m.presence;
  else if(m&&m.sig&&players.has(m.to))send(players.get(m.to),{sig:m.sig,from:id});
}
web.on("upgrade",(req,s)=>{
  const key=req.headers["sec-websocket-key"];
  if(!key||players.size>=32)return s.destroy();
  const accept=crypto.createHash("sha1").update(key+"258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
  s.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "+accept+"\r\n\r\n");
  const id="p"+crypto.randomBytes(5).toString("hex"),p={s,presence:{},imgs:new Map(),seen:Date.now()};
  players.set(id,p);send(p,{id});
  let buf=Buffer.alloc(0),parts=[];
  s.on("data",d=>{
    p.seen=Date.now();buf=Buffer.concat([buf,d]);
    while(buf.length>=6){
      const fin=buf[0]&128,op=buf[0]&15;let n=buf[1]&127,o=2;
      if(n===126){if(buf.length<8)return;n=buf.readUInt16BE(2);o=4}
      if(!(buf[1]&128)||n===127||n>16384)return s.destroy();
      if(buf.length<o+4+n)return;
      const mask=buf.subarray(o,o+4),data=Buffer.from(buf.subarray(o+4,o+4+n));
      for(let i=0;i<n;i++)data[i]^=mask[i%4];
      buf=buf.subarray(o+4+n);
      if(op===8)return s.end();
      if(op===9){frame(s,10,data);continue}
      if(op===10)continue;
      parts.push(data);
      if(parts.reduce((t,x)=>t+x.length,0)>16384)return s.destroy();
      if(fin){message(id,Buffer.concat(parts).toString());parts=[]}
    }
  });
  s.on("error",()=>{});
  s.on("close",()=>players.delete(id));
});
setInterval(()=>{
  for(const p of players.values()){
    if(p.s.writableLength>1e6)continue;
    // a imagem só é enviada quando muda
    const peers=[...players].map(([peer,q])=>{
      const {img,...presence}=q.presence;
      if(img&&p.imgs.get(peer)!==img){presence.img=img;p.imgs.set(peer,img)}
      return {peer,presence};
    });
    send(p,{peers});
  }
},50);
setInterval(()=>{for(const p of players.values()){if(Date.now()-p.seen>30000)p.s.destroy();else frame(p.s,9,Buffer.alloc(0))}},10000);
web.listen(PORT,()=>console.log("Jogo em http://localhost:"+PORT));
