/* Decodes HEIC/HEIF on the device. Uses libheif-js 1.23.7 (LGPL-3.0, see libheif-LICENSE.txt), file not modified. */
importScripts('libheif-bundle.js');
let ready;
const lib=()=>ready||(ready=(async()=>{const m=libheif();if(m.then)return await m;if(!m.HeifDecoder||!m.heif_context_alloc)await new Promise(r=>{m.onRuntimeInitialized=r;setTimeout(r,4000)});return m})());
/* iPhone photos use the Display P3 colour profile. Look for its name in the file header. */
function isP3(b){const n=Math.min(b.length-19,400000);for(let i=0;i<n;i++)if(b[i]===68){if(b[i+1]===105&&b[i+2]===115&&b[i+8]===80&&b[i+9]===51)return true;if(b[i+1]===0&&b[i+2]===105&&b[i+4]===115&&b[i+16]===80&&b[i+18]===51)return true}return false}
onmessage=async e=>{try{const m=await lib(),b=new Uint8Array(e.data),l=new m.HeifDecoder().decode(b);if(!l||!l.length)throw Error('empty');
 let im=l[0];for(const x of l)if(x.is_primary&&x.is_primary())im=x;
 const w=im.get_width(),h=im.get_height(),data=new Uint8ClampedArray(w*h*4);
 await new Promise((ok,no)=>im.display({data,width:w,height:h},d=>d?ok():no(Error('decode'))));
 for(const x of l)x.free&&x.free();
 postMessage({w,h,p3:isP3(b),buf:data.buffer},[data.buffer])}catch(x){postMessage({err:String(x&&x.message||x)})}};
