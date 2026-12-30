'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const origin='https://the-jersey-club.onrender.com';
const source=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');
const products=new Map(JSON.parse(source.match(/const products\s*=\s*(\[[\s\S]*?\]);/)[1]).map(p=>[p.id,p]));
const key=process.env.STRIPE_SECRET_KEY||'';
const testMode=/^(sk|rk)_test_/.test(key);
const liveMode=/^(sk|rk)_live_/.test(key)&&process.env.ENABLE_LIVE_CHECKOUT==='true';
const ready=testMode||liveMode;
const PROMO_CODE='JC2027';
function reply(res,status,obj){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(obj))}
async function body(req){let s='';for await(const chunk of req){s+=chunk;if(s.length>16384)throw Error('Request too large')}return JSON.parse(s)}
http.createServer(async(req,res)=>{
const url=new URL(req.url,'http://localhost');
if(url.pathname==='/health')return reply(res,200,{ok:true});
if(req.headers.origin===origin){res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type')}
if(req.method==='OPTIONS'){res.writeHead(req.headers.origin===origin?204:403);return res.end()}
if(req.method==='GET'&&url.pathname==='/api/config')return reply(res,200,{paymentReady:ready,testMode,promoCode:PROMO_CODE,promoPercent:10});
if(req.method!=='POST'||url.pathname!=='/api/checkout')return reply(res,404,{error:'Not found'});
if(req.headers.origin!==origin)return reply(res,403,{error:'Origin not permitted'});
if(!ready)return reply(res,503,{error:'Online payments are not activated'});
let input;try{input=await body(req)}catch{return reply(res,400,{error:'Invalid cart'})}
if(!Array.isArray(input.items)||!input.items.length||input.items.length>40)return reply(res,400,{error:'Invalid cart'});
const promo=String(input.promoCode||'').trim().toUpperCase();
if(promo&&promo!==PROMO_CODE)return reply(res,400,{error:'Invalid discount code'});
const params=new URLSearchParams({mode:'payment',success_url:origin+'/?payment=complete&session_id={CHECKOUT_SESSION_ID}',cancel_url:origin+'/?payment=cancelled','phone_number_collection[enabled]':'true','shipping_address_collection[allowed_countries][0]':'LB','shipping_address_collection[allowed_countries][1]':'CY','shipping_options[0][shipping_rate_data][type]':'fixed_amount','shipping_options[0][shipping_rate_data][fixed_amount][amount]':'500','shipping_options[0][shipping_rate_data][fixed_amount][currency]':'usd','shipping_options[0][shipping_rate_data][display_name]':'Delivery'});
if(promo)params.set('metadata[promo_code]',PROMO_CODE);
let i=0,qty=0;const seen=new Set();
for(const row of input.items){const p=products.get(row?.id);const size=row?.size;const n=row?.qty;const itemKey=row?.id+'|'+size;if(!p||!['S','M','L','XL','XXL'].includes(size)||!Number.isInteger(n)||n<1||n>99||seen.has(itemKey)||(qty+=n)>100)return reply(res,400,{error:'Invalid product, size or quantity'});seen.add(itemKey);const a='line_items['+i+++']';params.set(a+'[quantity]',String(n));params.set(a+'[price_data][currency]','usd');params.set(a+'[price_data][unit_amount]',String(Math.round(Math.round(p.price*100)*(promo?0.9:1))));params.set(a+'[price_data][product_data][name]',p.name+' — '+size);params.set(a+'[price_data][product_data][metadata][jersey_id]',p.id);}
try{const response=await fetch('https://api.stripe.com/v1/checkout/sessions',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/x-www-form-urlencoded'},body:params,signal:AbortSignal.timeout(20000)});const data=await response.json();if(!response.ok||typeof data.url!=='string'){console.error('Stripe session error',response.status,data.error?.code||data.error?.type||'unknown');return reply(res,502,{error:'Stripe checkout unavailable; contact the store'})}return reply(res,200,{url:data.url})}catch(e){console.error('Checkout failed',e.name);return reply(res,502,{error:'Checkout temporarily unavailable'})}
}).listen(Number(process.env.PORT||10000),'0.0.0.0');
